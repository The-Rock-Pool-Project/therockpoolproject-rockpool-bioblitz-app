import { Component, OnDestroy, OnInit } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { WebflowEvent } from 'src/app/models/event';
import { Team } from 'src/app/models/team';
import { TeamStats, UserStats, CreatureStats } from 'src/app/models/stats.model';
import { EventService } from 'src/app/services/event/event.service';
import { TeamService } from 'src/app/services/team/team.service';
import { StatsService } from 'src/app/services/stats/stats.service';
import { Observable, Subject } from 'rxjs';
import { takeUntil } from 'rxjs/operators';

@Component({
  selector: 'app-results',
  templateUrl: './results.page.html',
  styleUrls: ['./results.page.scss'],
})
export class ResultsPage implements OnInit, OnDestroy {
  event: WebflowEvent | undefined;
  teams: Team[] = [];
  withPotential = true;
  activeTab: 'teams' | 'blitzers' | 'creatures' = 'teams';

  teamStats: Array<TeamStats & { teamName?: string }> = [];
  userStats$!: Observable<UserStats[]>;
  creatureStats: CreatureStats[] = [];
  private destroy$ = new Subject<void>();

  constructor(
    private route: ActivatedRoute,
    private eventService: EventService,
    private teamService: TeamService,
    private statsService: StatsService
  ) {}

  async ngOnInit() {
    const slug = this.route.snapshot.paramMap.get('event');
    this.event = slug
      ? await this.eventService.getCurrentEvent(slug)
      : await this.eventService.getCurrentEvent();
    if (!this.event) return;

    const now = new Date();
    const obsEnd = this.eventService.obsEndTime;
    this.withPotential = obsEnd ? now < obsEnd : true;

    this.teams = await this.teamService.getTeams(this.event.fieldData.slug);

    this.statsService.getTeamStats(this.event.fieldData.slug)
      .pipe(takeUntil(this.destroy$))
      .subscribe((data) => {
        this.teamStats = data.map(stat => ({
          ...stat,
          teamName: this.teams.find(t => t.id === stat.teamId)?.teamName || 'Unknown Team',
        }));
      });
    this.userStats$ = this.statsService.getUserStats(this.event.fieldData.slug);

    this.creatureStats = await this.statsService.getCreatureStats(this.event.fieldData.slug);
  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
  }
}
