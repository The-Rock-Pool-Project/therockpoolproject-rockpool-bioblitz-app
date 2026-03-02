import { Component, OnInit } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { CATEGORIES } from 'src/app/constants/taxa.constants';
import { WebflowEvent } from 'src/app/models/event';
import { Team } from 'src/app/models/team';
import { EventService } from 'src/app/services/event/event.service';
import { TeamService } from 'src/app/services/team/team.service';

@Component({
  selector: 'app-event',
  templateUrl: './event.page.html',
  styleUrls: ['./event.page.scss'],
})
export class EventPage implements OnInit {

    public teams: Team[] = [];
    public event: WebflowEvent | undefined;
    public tabValue = 'teams';
    public taxons = CATEGORIES;
    
    constructor(
      private teamService: TeamService,
      private eventService: EventService,
      private route: ActivatedRoute
    ) { 
      
    }

    async ngOnInit() {
      const slug = this.route.snapshot.paramMap.get('event');
      if (slug) {
        this.event = await this.eventService.getCurrentEvent(slug);
        if (!this.event) return;
        this.teams = await this.teamService.getTeams(this.event?.fieldData.slug);
      }
    }

}
