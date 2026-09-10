import { Component, inject } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { BehaviorSubject, Observable } from 'rxjs';
import { EventService } from 'src/app/services/event/event.service';
import { TeamService } from 'src/app/services/team/team.service';
import { UserService } from 'src/app/services/user/user.service';

@Component({
    selector: 'app-event-tabs',
    templateUrl: './event-tabs.page.html',
    styleUrls: ['./event-tabs.page.scss'],
    standalone: false
})
export class EventTabsPage {
  private teamService = inject(TeamService);
  private eventService = inject(EventService);
  private userService = inject(UserService);
  private route = inject(ActivatedRoute);


  public currentTeam: BehaviorSubject<any>;
  public isMember: Observable<boolean> | null = null;

  constructor() {
    const slug = this.route.snapshot.paramMap.get('event');
    this.currentTeam = this.teamService.currentTeam;
    if (this.userService.userData && slug) {
      this.isMember = this.eventService.isUserAMember(this.userService.userData?.email, slug);
    }
  }
}
