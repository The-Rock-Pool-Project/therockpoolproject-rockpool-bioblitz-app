import { Component, OnInit, OnDestroy, inject } from '@angular/core';
import { EventService } from 'src/app/services/event/event.service';
import { TeamService } from 'src/app/services/team/team.service';
import { StatsService } from 'src/app/services/stats/stats.service';
import { ActivatedRoute } from '@angular/router';
import { AppEvent } from 'src/app/models/event-domain';
import { Subscription } from 'rxjs';
import { InatDataService } from 'src/app/services/inat-data/inat-data.service';
import { UserService } from 'src/app/services/user/user.service';

type SortBy = 'time' | 'name' | 'score' | 'recorder';

interface ObservationGroup {
  teamName: string | null;
  observations: any[];
}


@Component({
    selector: 'app-observations',
    templateUrl: './observations.page.html',
    styleUrls: ['./observations.page.scss'],
    standalone: false
})
export class ObservationsPage implements OnInit, OnDestroy {
  private eventService = inject(EventService);
  private teamService = inject(TeamService);
  private statsService = inject(StatsService);
  private route = inject(ActivatedRoute);
  private inatDataService = inject(InatDataService);
  private userService = inject(UserService);

  event: AppEvent | undefined;

  // Filter state.
  filterTeam = 'all';
  groupByTeam = false;
  sortBy: SortBy = 'time';

  // Displayed list — a single group when ungrouped, one per team when grouped.
  groups: ObservationGroup[] = [];

  // Teams for the "Filter by team" dropdown options.
  teams: any[] = [];

  // Header stats — distinct species count + summed team scores.
  speciesCount = 0;
  potentialScore = 0;
  verifiedScore = 0;

  private rawObservations: any[] = [];
  private teamNames = new Map<string, string>();
  private obsSub?: Subscription;
  private statsSub?: Subscription;

  async ngOnInit() {
    // Resolve the viewer's iNat login so the cards know which records are
    // theirs. Fire-and-forget: user docs created since sharing shipped
    // already carry it, and the share control simply stays hidden until it
    // lands rather than blocking the list.
    this.userService.ensureInatLogin();

    const slug = this.route.snapshot.paramMap.get('event');
    if (slug) {
      this.event = await this.eventService.getCurrentEvent(slug);
    }
    if (!this.event?.slug) return;

    const teams = await this.teamService.getTeams(this.event.slug);
    // Sort alphabetically by team name (case-insensitive) so the filter
    // dropdown is predictable. Use a locale-aware comparator so accented
    // characters sort sensibly.
    this.teams = [...teams].sort((a, b) =>
      (a?.teamName ?? '').localeCompare(b?.teamName ?? '', undefined, { sensitivity: 'base' }),
    );
    for (const t of this.teams) {
      this.teamNames.set(t.code, t.teamName);
    }

    this.obsSub = this.inatDataService
      .getFirebaseObservationsByEvent(this.event.slug)
      .subscribe((obs) => {
        this.rawObservations = obs ?? [];
        this.recomputeSpeciesCount();
        this.rebuild();
      });

    // Sum potential + verified across teams — same source as the Results
    // page leaderboard, so the bubble values match what the league table
    // shows. teamStats are written by the sync function's
    // `recalculateStatsForEvent`.
    this.statsSub = this.statsService
      .getTeamStats(this.event.slug)
      .subscribe((stats) => {
        this.potentialScore = stats.reduce((sum, s) => sum + (s.potentialScore || 0), 0);
        this.verifiedScore = stats.reduce((sum, s) => sum + (s.actualScore || 0), 0);
      });
  }

  ngOnDestroy(): void {
    this.obsSub?.unsubscribe();
    this.statsSub?.unsubscribe();
  }

  /** Distinct taxa across the loaded observations. */
  private recomputeSpeciesCount(): void {
    const set = new Set<number>();
    for (const o of this.rawObservations) {
      const tid = Number(o?.taxonId);
      if (Number.isFinite(tid) && tid > 0) set.add(tid);
    }
    this.speciesCount = set.size;
  }

  /** Re-applies the current sort + grouping when a filter control changes. */
  onFilterChange(): void {
    this.rebuild();
  }

  /** Recomputes `groups` from the raw observations + current filter state. */
  private rebuild(): void {
    const filtered = this.filterTeam === 'all'
      ? this.rawObservations
      : this.rawObservations.filter((o) => o?.teamId === this.filterTeam);
    const sorted = [...filtered].sort(this.comparator());

    if (!this.groupByTeam) {
      this.groups = [{ teamName: null, observations: sorted }];
      return;
    }

    const byTeam = new Map<string, any[]>();
    for (const obs of sorted) {
      const code = obs?.teamId || '';
      if (!byTeam.has(code)) byTeam.set(code, []);
      byTeam.get(code)!.push(obs);
    }
    this.groups = [...byTeam.entries()]
      .map(([code, observations]) => ({
        teamName: this.teamNames.get(code) || 'No team',
        observations,
      }))
      .sort((a, b) => a.teamName.localeCompare(b.teamName));
  }

  private comparator(): (a: any, b: any) => number {
    switch (this.sortBy) {
      case 'name':
        return (a, b) => (a?.name || '').localeCompare(b?.name || '');
      case 'score':
        return (a, b) => (b?.score || 0) - (a?.score || 0);
      case 'recorder':
        return (a, b) => (a?.userId || '').localeCompare(b?.userId || '');
      case 'time':
      default:
        return (a, b) => this.obsTime(b) - this.obsTime(a);
    }
  }

  /**
   * Open the iNaturalist observations page for this event's project in a new
   * tab. Scoped to the project when we have an `inatProjectId`; falls back
   * to the global observations page otherwise.
   */
  openInaturalist() {
    const projectId = this.event?.inatProjectId;
    const url = projectId ?
      `https://www.inaturalist.org/observations?project_id=${projectId}` :
      "https://www.inaturalist.org/observations";
    window.open(url, "_blank", "noopener");
  }

  /**
   * Milliseconds for an observation's timestamp — tolerant of Firestore
   * Timestamps, `{ seconds }` shapes, and plain Date / ISO values.
   */
  private obsTime(o: any): number {
    const t = o?.timestamp;
    if (!t) return 0;
    if (typeof t.toMillis === 'function') return t.toMillis();
    if (typeof t.seconds === 'number') return t.seconds * 1000;
    return new Date(t).getTime();
  }
}
