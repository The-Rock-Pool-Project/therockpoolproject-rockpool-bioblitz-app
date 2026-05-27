import { Component, OnDestroy, OnInit, inject } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { AppEvent } from 'src/app/models/event-domain';
import { Team } from 'src/app/models/team';
import { TeamStats, UserStats } from 'src/app/models/stats.model';
import { EventService } from 'src/app/services/event/event.service';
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
  private teamService = inject(TeamService);
  private statsService = inject(StatsService);

  event: AppEvent | undefined;
  teams: Team[] = [];
  withPotential = true;
  activeTab: 'teams' | 'blitzers' = 'teams';

  teamStats: Array<Ranked<TeamStats & { teamName?: string }>> = [];
  userStats$!: Observable<Ranked<UserStats>[]>;
  memberCount = 0;
  additionalParticipants = 0;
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

    this.statsService.getTeamStats(this.event.slug)
      .pipe(takeUntil(this.destroy$))
      .subscribe((data) => {
        const named = data.map(stat => ({
          ...stat,
          teamName: this.teams.find(t => t.id === stat.teamId)?.teamName || 'Unknown Team',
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
