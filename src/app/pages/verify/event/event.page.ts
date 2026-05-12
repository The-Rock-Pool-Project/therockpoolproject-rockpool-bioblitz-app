import { Component, OnInit, inject } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { CATEGORIES } from 'src/app/constants/taxa.constants';
import { AppEvent } from 'src/app/models/event-domain';
import { Team } from 'src/app/models/team';
import { EventService } from 'src/app/services/event/event.service';
import { TeamService } from 'src/app/services/team/team.service';

@Component({
    selector: 'app-event',
    templateUrl: './event.page.html',
    styleUrls: ['./event.page.scss'],
    standalone: false
})
export class EventPage implements OnInit {
    private teamService = inject(TeamService);
    private eventService = inject(EventService);
    private route = inject(ActivatedRoute);


    public teams: Team[] = [];
    public event: AppEvent | undefined;
    public tabValue = 'teams';
    public taxons = CATEGORIES;

    async ngOnInit() {
      const slug = this.route.snapshot.paramMap.get('event');
      if (slug) {
        this.event = await this.eventService.getCurrentEvent(slug);
        if (!this.event) return;
        this.teams = await this.teamService.getTeams(this.event?.slug);
      }
    }

}
