import { Component, OnInit } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { Observable } from 'rxjs';
import { Team } from 'src/app/models/team';
import { EventService } from 'src/app/services/event/event.service';
import { InatDataService } from 'src/app/services/inat-data/inat-data.service';
import { TeamService } from 'src/app/services/team/team.service';

@Component({
  selector: 'app-teams',
  templateUrl: './teams.page.html',
  styleUrls: ['./teams.page.scss'],
})
export class TeamsPage implements OnInit {

  public team: Team | undefined;
  public observations$!: Observable<any[]>;

  constructor(
    private route: ActivatedRoute,
    private teamService: TeamService,
    private inatDatService: InatDataService,
    private eventService: EventService
  ) {}
  
  async ngOnInit() {
    const teamId = this.route.snapshot.paramMap.get('team');
    const eventId = this.route.snapshot.paramMap.get('event');
    if (!teamId || !eventId) return;
    const data = await this.teamService.teamExists(teamId, eventId);
    if (!data) return;
    this.team = data.data() as Team;
    await this.eventService.getCurrentEvent(eventId);
    this.inatDatService.obsWatchByProp('teamId', teamId).subscribe(async () => {
      if (this.team) {
        const observables = this.inatDatService.getUserAndTeamObservations(eventId, undefined, teamId);
        if (observables.teamObservations$) this.observations$ = observables.teamObservations$;
      }
    })
    /*App.addListener('appStateChange', async (state) => {
      if (state.isActive && this.team) {
        this.observations = await this.inatDatService.getObservations(this.team.inatUsers, this.eventService.startTime, this.eventService.obsEndTime);
      }
    })*/
  }

}
