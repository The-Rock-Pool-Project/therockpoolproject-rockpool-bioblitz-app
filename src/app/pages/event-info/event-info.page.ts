import { Component, OnDestroy, OnInit } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { interval, Observable, Subject, Subscription } from 'rxjs';
import { takeUntil } from 'rxjs/operators';
import moment from 'moment';
import { WebflowEvent } from 'src/app/models/event';
import { EventService } from 'src/app/services/event/event.service';
import { InatDataService } from 'src/app/services/inat-data/inat-data.service';
import { UserService } from 'src/app/services/user/user.service';
import { AuthService } from 'src/app/services/auth/auth.service';
import { TeamService } from 'src/app/services/team/team.service';

@Component({
  selector: 'app-event-info',
  templateUrl: './event-info.page.html',
  styleUrls: ['./event-info.page.scss'],
})
export class EventInfoPage implements OnInit, OnDestroy {
  public event?: WebflowEvent;
  public isMember: Observable<boolean> | null = null;
  public hasResults = false;
  public hasTeam = false;
  public canJoin: boolean = true;
  public isJoiningGame = false;

  public rollingMessages: string[] = [
    'Joining the project...',
    'Identifying seaweed...',
    'Assembling crab nets...',
    'Joining the project...',
    'Looking under rocks...',
    'Fetching saltwater stats...'
  ];
  public currentMessage = this.rollingMessages[0];
  private messageIndex = 0;
  private messageIntervalSub?: Subscription;
  private endTimeCheckSub?: Subscription;
  private destroy$ = new Subject<void>();

  constructor(
    private eventService: EventService,
    private route: ActivatedRoute,
    private router: Router,
    private inatDataService: InatDataService,
    private userService: UserService,
    private authService: AuthService,
    private teamService: TeamService
  ) {}

  async ngOnInit() {
    const slug = this.route.snapshot.paramMap.get('event')!;
    this.event = await this.eventService.getCurrentEvent(slug);
    const now = new Date();
    this.isMember = this.eventService.isMember;

    const endTime = this.eventService.endTime;
    const startTime = this.eventService.startTime;

    if (startTime && endTime) {
      this.hasResults = startTime < now;
      // rockpool must put in a valid project ID for people to be able tp join
      this.canJoin = now <= endTime && this.event?.fieldData['project-id'] !== 'the-rock-pool-project';
      this.endTimeCheckSub = interval(1000).subscribe(() => {
        const current = new Date();
        if (!this.hasResults && current > startTime) {
          this.hasResults = true;
        }
      });
    }

    const uid = this.authService.getCurrentUserUid();
    await this.teamService.loadUserTeam(uid, slug);
    this.teamService.currentTeam.pipe(takeUntil(this.destroy$)).subscribe(team => {
      this.hasTeam = !!team;
    });
  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
    this.endTimeCheckSub?.unsubscribe();
    this.messageIntervalSub?.unsubscribe();
  }

  formatDate() {
    return moment(
      this.event?.fieldData[
        'date---helps-us-only-shows-upcoming-events-we-cant-do-this-using-the-date-and-time-field'
        ]
    ).format('Do MMM YYYY');
  }

  async joinGame(): Promise<void> {
    if (this.isJoiningGame) return;
    this.isJoiningGame = true;
    this.startRollingMessages();

    try {
      const uid = this.authService.getCurrentUserUid();
      if (!uid) throw new Error('You must be logged in to join a game.');

      if (!this.userService.userData) {
        await this.userService.getDetails(uid);
      }

      if (!this.event || !this.userService.userData) {
        throw new Error('Missing event or user data.');
      }

      await this.inatDataService.refetchAPIToken();

      const projId = this.event.fieldData['project-id'];
      if (projId) {
        const projects = await this.inatDataService.findProject(projId);
        if (projects?.length) {
          await this.inatDataService.setUserProject(projects[0].id);
        }
      }

      await this.eventService.addToEvent(this.event, this.userService.userData);
      this.stopRollingMessages();

      this.router.navigate(['/event', this.event.fieldData.slug, 'team']);
    } catch (err) {
      console.error(err);
      alert('An error occurred while joining the event.');
      this.stopRollingMessages();
      this.isJoiningGame = false;
    }
  }

  startRollingMessages() {
    this.messageIndex = 0;
    this.currentMessage = this.rollingMessages[this.messageIndex];
    this.messageIntervalSub = interval(3000).subscribe(() => {
      this.messageIndex = (this.messageIndex + 1) % this.rollingMessages.length;
      this.currentMessage = this.rollingMessages[this.messageIndex];
    });
  }

  stopRollingMessages() {
    this.messageIntervalSub?.unsubscribe();
    this.messageIntervalSub = undefined;
  }

  async navigateToTeam() {
    if (!this.event) return;

    this.router.navigate([
      '/event',
      this.event.fieldData.slug,
      'team',
    ]);
  }

  goToResults() {
    const now = new Date();
    const startTime = this.eventService.startTime;
    if (startTime && now >= startTime) {
      this.router.navigate(['/event', this.event?.fieldData.slug, 'results']);
    } else {
      alert('Results will be available once the event starts.');
    }
  }
}
