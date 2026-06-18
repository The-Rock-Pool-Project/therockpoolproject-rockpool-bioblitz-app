import { Component, OnDestroy, OnInit, inject } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { AppEvent } from 'src/app/models/event-domain';
import { Team } from 'src/app/models/team';
import { TeamStats, UserStats } from 'src/app/models/stats.model';
import { AttendeeRow, AttendeesSummary, EventService } from 'src/app/services/event/event.service';
import { AuthService } from 'src/app/services/auth/auth.service';
import { TeamService } from 'src/app/services/team/team.service';
import { StatsService } from 'src/app/services/stats/stats.service';
import { Observable, Subject } from 'rxjs';
import { map, takeUntil } from 'rxjs/operators';

type Ranked<T> = T & { rank: number; joint: boolean };

@Component({
    selector: 'app-results',
    templateUrl: './results.page.html',
    styleUrls: ['./results.page.scss'],
    standalone: false
})
export class ResultsPage implements OnInit, OnDestroy {
  private route = inject(ActivatedRoute);
  private eventService = inject(EventService);

  /**
   * Whether the event ended before now. Drives the empty-state copy on the
   * Teams / Bioblitzers leaderboards — historic events that ran on the
   * previous Rock Pool Project app never had their team data imported, so
   * the "scores will appear soon" copy is misleading for them.
   */
  get isHistoric(): boolean {
    const end = this.eventService.endTime;
    return !!end && end.getTime() < Date.now();
  }
  private teamService = inject(TeamService);
  private statsService = inject(StatsService);
  private authService = inject(AuthService);

  event: AppEvent | undefined;
  teams: Team[] = [];
  withPotential = true;
  activeTab: 'teams' | 'blitzers' | 'attendees' = 'teams';

  teamStats: Array<Ranked<TeamStats & { teamName?: string }>> = [];
  userStats$!: Observable<Ranked<UserStats>[]>;
  memberCount = 0;
  additionalParticipants = 0;

  isParticipant = false;
  attendees: AttendeeRow[] = [];
  attendeesSummary: AttendeesSummary | null = null;
  attendeesLoading = false;
  attendeesError: string | null = null;
  private attendeesLoaded = false;
  private destroy$ = new Subject<void>();

  async ngOnInit() {
    const slug = this.route.snapshot.paramMap.get('event');
    this.event = slug
      ? await this.eventService.getCurrentEvent(slug)
      : await this.eventService.getCurrentEvent();
    if (!this.event) return;

    const now = new Date();
    const obsEnd = this.eventService.obsEndTime;
    this.withPotential = obsEnd ? now < obsEnd : true;

    this.teams = await this.teamService.getTeams(this.event.slug);

    const fbEvent = await this.eventService.getFBEvent(this.event.slug);
    this.memberCount = fbEvent?.members?.length ?? 0;
    this.additionalParticipants = Object.values(fbEvent?.participants ?? {})
      .reduce((total: number, p: any) => total + (p?.childrenCount || 0), 0);

    const uid = this.authService.getCurrentUserUid();
    this.isParticipant = !!(uid && fbEvent?.participants?.[uid]);

    this.statsService.getTeamStats(this.event.slug)
      .pipe(takeUntil(this.destroy$))
      .subscribe(async (data) => {
        // Re-fetch teams when stats reference any teamId we don't know about
        // yet. `this.teams` is loaded once in ngOnInit, so a team created
        // after the page mounted would otherwise look like an orphan and get
        // dropped below.
        if (this.event?.slug) {
          const unknown = data.some(s => !this.teams.find(t => t.id === s.teamId));
          if (unknown) {
            this.teams = await this.teamService.getTeams(this.event.slug);
          }
        }

        // Drop orphan teamStats whose team doc has been deleted — they would
        // otherwise show as "Unknown Team" rows. Then dedupe to keep the
        // highest-scoring entry per teamId, in case addTeam was attempted
        // more than once and left duplicate teamStats with the same teamId.
        const byTeam = new Map<string, TeamStats>();
        for (const stat of data) {
          const team = this.teams.find(t => t.id === stat.teamId);
          if (!team) continue;
          const existing = byTeam.get(stat.teamId);
          if (
            !existing ||
            stat.actualScore > existing.actualScore ||
            (stat.actualScore === existing.actualScore && stat.potentialScore > existing.potentialScore)
          ) {
            byTeam.set(stat.teamId, stat);
          }
        }
        const named = [...byTeam.values()]
          .sort((a, b) => b.actualScore - a.actualScore || b.potentialScore - a.potentialScore)
          .map(stat => ({
            ...stat,
            teamName: this.teams.find(t => t.id === stat.teamId)?.teamName ?? '',
          }));
        this.teamStats = this.attachRanks(named);
      });
    this.userStats$ = this.statsService
      .getUserStats(this.event.slug)
      .pipe(map((stats) => this.attachRanks(stats)));
  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
  }

  async onTabChange() {
    if (this.activeTab === 'attendees' && !this.attendeesLoaded) {
      await this.loadAttendees();
    }
  }

  private async loadAttendees() {
    if (!this.event?.slug) return;
    this.attendeesLoading = true;
    this.attendeesError = null;
    try {
      const result = await this.eventService.getEventAttendees(this.event.slug);
      // Group attendees by team alphabetically, then by display name within
      // each team. Teamless attendees ("No team" / null teamName) go to the
      // bottom so the named teams read cleanly at the top.
      const nameCompare = (a: string, b: string) =>
        a.localeCompare(b, undefined, { sensitivity: 'base' });
      this.attendees = [...result.attendees].sort((a, b) => {
        const aTeam = a.teamName ?? '';
        const bTeam = b.teamName ?? '';
        if (!aTeam && bTeam) return 1;
        if (aTeam && !bTeam) return -1;
        const byTeam = nameCompare(aTeam, bTeam);
        if (byTeam !== 0) return byTeam;
        return nameCompare(a.displayName ?? '', b.displayName ?? '');
      });
      this.attendeesSummary = result.summary;
      this.attendeesLoaded = true;
    } catch (err) {
      console.error('[results] failed to load attendees', err);
      this.attendeesError = 'Could not load attendees.';
    } finally {
      this.attendeesLoading = false;
    }
  }

  // Competition ranking (1,1,3): rows with identical actualScore +
  // potentialScore share a rank and the next non-tied row skips ahead. A row
  // is marked `joint: true` when it shares its rank with the row above or
  // below, so the UI can suffix it with "(joint)".
  private attachRanks<T extends { actualScore: number; potentialScore: number }>(
    items: T[],
  ): Ranked<T>[] {
    const result: Ranked<T>[] = [];
    for (let i = 0; i < items.length; i++) {
      const prev = items[i - 1];
      const next = items[i + 1];
      const tied = (a: T, b?: T) =>
        !!b && a.actualScore === b.actualScore && a.potentialScore === b.potentialScore;
      const tiedPrev = tied(items[i], prev);
      const tiedNext = tied(items[i], next);
      const rank = tiedPrev ? result[i - 1].rank : i + 1;
      result.push({ ...items[i], rank, joint: tiedPrev || tiedNext });
    }
    return result;
  }
}
