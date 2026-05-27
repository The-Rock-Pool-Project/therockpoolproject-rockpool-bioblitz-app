import { Component, OnDestroy, OnInit, inject } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { EventService } from 'src/app/services/event/event.service';
import { TeamService } from 'src/app/services/team/team.service';
import { StatsService } from 'src/app/services/stats/stats.service';
import { AppEvent } from 'src/app/models/event-domain';
import { Team } from 'src/app/models/team';
import { UserStats } from 'src/app/models/stats.model';
import { AlertController, ModalController } from '@ionic/angular';
import { TeamModalPage } from '../team-modal/team-modal.page';
import { EMPTY, Subject } from 'rxjs';
import { filter, switchMap, takeUntil } from 'rxjs/operators';

@Component({
    selector: 'app-teams',
    templateUrl: './teams.page.html',
    styleUrls: ['./teams.page.scss'],
    standalone: false
})
export class TeamsPage implements OnInit, OnDestroy {
  private eventService = inject(EventService);
  private teamService = inject(TeamService);
  private statsService = inject(StatsService);
  private modalCtrl = inject(ModalController);
  private alertCtrl = inject(AlertController);
  private route = inject(ActivatedRoute);

  event: AppEvent | undefined;
  userTeam: Team | undefined;
  statsArray: UserStats[] = [];
  loading = true;
  currentUserId: string = '';
  canLeaveTeam: boolean = false;
  private destroy$ = new Subject<void>();

  async ngOnInit() {
    const slug = this.route.snapshot.paramMap.get('event');
    this.event = slug
      ? await this.eventService.getCurrentEvent(slug)
      : await this.eventService.getCurrentEvent();

    if (!this.event) return;

    this.currentUserId = await this.statsService.getCurrentUserId();

    this.teamService.currentTeam
      .pipe(
        filter((v) => !!v),
        switchMap((team) => {
          this.userTeam = team;
          this.loading = false;
          if (team?.members?.length && this.event?.slug) {
            return this.statsService.getStatsForUserIds(team.members, this.event.slug);
          }
          return EMPTY;
        }),
        takeUntil(this.destroy$)
      )
      .subscribe((data) => {
        this.statsArray = data;
        const myStats = this.statsArray.find(stat => stat.userId === this.currentUserId);
        this.canLeaveTeam = myStats?.observationCount === 0;
      });
  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
  }

  async leaveTeam() {
    if (!this.userTeam || !this.event) return;

    const alert = await this.alertCtrl.create({
      header: 'Please confirm',
      message: 'Are you sure you want to leave the team?',
      buttons: [
        {
          text: 'Cancel',
          role: 'cancel'
        },
        {
          text: 'Ok',
          handler: async() => {
            if (!this.userTeam || !this.event) return;
            try {
            await this.teamService.removeUserFromTeam(this.currentUserId, this.userTeam.code, this.event.slug);
            this.userTeam = undefined;
            this.statsArray = [];
            } catch (error) {
              console.error('Failed to leave team:', error);
            }
          }
        }
      ]
    })
    alert.present();
  }

  async openTeamModal(action: 'create' | 'join') {
    const modal = await this.modalCtrl.create({
      component: TeamModalPage,
      componentProps: { mode: action, eventId: this.event?.slug },
      cssClass: 'full-screen-modal'
    });
    await modal.present();
    await modal.onDidDismiss();
    // Re-trigger team load so currentTeam + stats listener get a fresh
    // snapshot. The in-modal loadUserTeam fires before the Firestore listen
    // channel may have synced the just-written team/userStats docs.
    if (this.event?.slug && this.currentUserId) {
      await this.teamService.loadUserTeam(this.currentUserId, this.event.slug);
    }
  }
}
