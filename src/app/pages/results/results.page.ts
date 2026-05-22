import { Component, OnDestroy, OnInit, inject } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { AppEvent } from 'src/app/models/event-domain';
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
  activeTab: 'teams' | 'blitzers' | 'creatures' = 'teams';

  teamStats: Array<TeamStats & { teamName?: string }> = [];
  userStats$!: Observable<UserStats[]>;
  creatureStats: CreatureStats[] = [];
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
        this.teamStats = data.map(stat => ({
          ...stat,
          teamName: this.teams.find(t => t.id === stat.teamId)?.teamName || 'Unknown Team',
        }));
      });
    this.userStats$ = this.statsService.getUserStats(this.event.slug);

    this.creatureStats = await this.statsService.getCreatureStats(this.event.slug);
  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
  }
}
