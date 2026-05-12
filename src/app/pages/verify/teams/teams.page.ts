import { Component, OnDestroy, OnInit, inject } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { Observable, Subject } from 'rxjs';
import { takeUntil } from 'rxjs/operators';
import { Team } from 'src/app/models/team';
import { EventService } from 'src/app/services/event/event.service';
import { InatDataService } from 'src/app/services/inat-data/inat-data.service';
import { TeamService } from 'src/app/services/team/team.service';

@Component({
    selector: 'app-teams',
    templateUrl: './teams.page.html',
    styleUrls: ['./teams.page.scss'],
    standalone: false
})
export class TeamsPage implements OnInit, OnDestroy {
  private route = inject(ActivatedRoute);
  private teamService = inject(TeamService);
  private inatDatService = inject(InatDataService);
  private eventService = inject(EventService);


  public team: Team | undefined;
  public observations$!: Observable<any[]>;
  private destroy$ = new Subject<void>();
  
  async ngOnInit() {
    const teamId = this.route.snapshot.paramMap.get('team');
    const eventId = this.route.snapshot.paramMap.get('event');
    if (!teamId || !eventId) return;
    const data = await this.teamService.teamExists(teamId, eventId);
    if (!data) return;
    this.team = data.data() as Team;
    await this.eventService.getCurrentEvent(eventId);
    this.inatDatService.obsWatchByProp('teamId', teamId)
      .pipe(takeUntil(this.destroy$))
      .subscribe(async () => {
        if (this.team) {
          const observables = this.inatDatService.getUserAndTeamObservations(eventId, undefined, teamId);
          if (observables.teamObservations$) this.observations$ = observables.teamObservations$;
        }
      })
  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
  }

}
