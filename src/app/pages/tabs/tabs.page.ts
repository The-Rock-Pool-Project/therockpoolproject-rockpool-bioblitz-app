import { Component } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { BehaviorSubject, Observable } from 'rxjs';
import { EventService } from 'src/app/services/event/event.service';
import { TeamService } from 'src/app/services/team/team.service';
import { UserService } from 'src/app/services/user/user.service';

@Component({
  selector: 'app-tabs',
  templateUrl: './tabs.page.html',
  styleUrls: ['./tabs.page.scss'],
})
export class TabsPage {

  public currentTeam: BehaviorSubject<any>;
  public isMember: Observable<boolean> | null = null;

  constructor(
    private teamService: TeamService,
    private eventService: EventService,
    private userService: UserService,
    private route: ActivatedRoute
  ) {
    const slug = this.route.snapshot.paramMap.get('event');
    this.currentTeam = this.teamService.currentTeam;
    if (this.userService.userData && slug) {
      this.isMember = this.eventService.isUserAMember(this.userService.userData?.email, slug);
    }
  }
  
}
