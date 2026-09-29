import { Component, OnDestroy, OnInit, inject } from '@angular/core';
import { AlertController, ModalController } from '@ionic/angular';
import { TeamModalPage } from '../team-modal/team-modal.page';
import { ActivatedRoute, Router } from '@angular/router';
import { EMPTY, interval, Observable, Subject, Subscription } from 'rxjs';
import { switchMap, takeUntil } from 'rxjs/operators';
import { format } from 'date-fns';
import { AppEvent } from 'src/app/models/event-domain';
import { EventService } from 'src/app/services/event/event.service';
import { InatDataService } from 'src/app/services/inat-data/inat-data.service';
import { InatAuthService } from 'src/app/services/inat-auth/inat-auth.service';
import { UserService } from 'src/app/services/user/user.service';
import { AuthService } from 'src/app/services/auth/auth.service';
import { TeamService } from 'src/app/services/team/team.service';
import { StatsService } from 'src/app/services/stats/stats.service';
import { Team } from 'src/app/models/team';
import { Firestore, collection, doc, getCountFromServer, getDoc, query, where } from '@angular/fire/firestore';
import { Functions, httpsCallable } from '@angular/fire/functions';
import { ToastController } from '@ionic/angular';
import { TeamState, canStillJoinTeam, teamState } from 'src/app/utils/team-membership';
import { ForceSyncResult, describeSync } from 'src/app/utils/sync-report';

@Component({
    selector: 'app-event-info',
    templateUrl: './event-info.page.html',
    styleUrls: ['./event-info.page.scss'],
    standalone: false
})
export class EventInfoPage implements OnInit, OnDestroy {
  private eventService = inject(EventService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private inatDataService = inject(InatDataService);
  private inatAuthService = inject(InatAuthService);
  private userService = inject(UserService);
  private authService = inject(AuthService);
  private teamService = inject(TeamService);
  private statsService = inject(StatsService);
  private alertController = inject(AlertController);
  private modalCtrl = inject(ModalController);
  private firestore: Firestore = inject(Firestore);
  private functions = inject(Functions);
  private toastCtrl = inject(ToastController);

  // --- Admin sync panel -------------------------------------------------
  // Only rendered for admins (admins/{iNatLogin} doc). The button is a
  // convenience: forceEventSync re-checks admin status server-side, so
  // nothing here is a security boundary.
  public isAdmin = false;
  public syncLastSyncAt?: Date;
  public syncStoredObs?: number;
  public syncRunning = false;
  public syncStatusError = false;

  public event?: AppEvent;
  public username?: string;
  public profilePic?: string;
  public isMember: Observable<boolean> | null = null;
  public hasResults = false;
  public hasTeam = false;
  /**
   * Three-state version of `hasTeam`.
   *
   * `hasTeam` is false both before the team has loaded and when there is no
   * team, so anything rendered from it alone flashes at people who do have
   * one. Use this for the prompt; `hasTeam` still drives the status block.
   */
  public teamStatus: TeamState = 'loading';
  public team?: Team;
  // Display names for team members, keyed by iNat login. Populated from the
  // server-side `getEventAttendees` callable so we can show real first +
  // last names instead of iNat handles. Misses fall back to the login.
  public teamMemberNames = new Map<string, string>();
  public canLeaveTeam = false;
  public canJoin: boolean = true;
  /**
   * Whether joining a team can still change anything.
   *
   * DELIBERATELY WIDER THAN `canJoin`, which ends at
   * max(endsAt, verifyEndsAt ?? start+4d). The sync keeps attributing for
   * five days after the event ends, so there is a window where the old gate
   * hid the button while joining a team still worked, 38 hours of it at
   * Kilve. See utils/team-membership.ts.
   */
  public canJoinTeam: boolean = true;
  public isJoiningGame = false;
  public start?: Date;
  public timerDisplay = '...';

  // Children-count declared on join (Story 3.2 — funder head-count reporting).
  public childrenCount = 0;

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

  async ngOnInit() {
    const slug = this.route.snapshot.paramMap.get('event')!;
    this.event = await this.eventService.getCurrentEvent(slug);
    const now = new Date();

    const uid = this.authService.getCurrentUserUid();
    if (uid) {
      this.loadProfile(uid);
    }

    // Fire-and-forget: the admin panel is supplementary, so a slow or failed
    // lookup must not hold up the page for everyone else.
    this.loadAdminSyncStatus();
    const email = this.authService.getCurrentUser()?.email ?? null;
    if (email && this.event?.slug) {
      this.isMember = this.eventService.isUserAMember(email, this.event.slug);
    } else {
      this.isMember = this.eventService.isMember;
    }

    const endTime = this.eventService.endTime;
    const startTime = this.eventService.startTime;
    const obsEndTime = this.eventService.obsEndTime;
    this.start = startTime;
    this.updateTimer();

    if (startTime && endTime) {
      this.hasResults = startTime < now;
      // Join stays open through whichever window is later: the live/iNat-d2
      // end (endTime) or the admin-declared review window (obsEndTime =
      // verifyEndsAt, else startTime + 4 days midnight fallback). The
      // earlier `obsEndTime ?? endTime` collapsed to obsEndTime whenever
      // it existed, so an event whose owner extended iNat's d2 (endTime
      // future) could still be gated by a past start+4d fallback — hiding
      // the join button while the timer was still counting down.
      const joinCutoff = new Date(Math.max(
        endTime.getTime(),
        obsEndTime?.getTime() ?? 0,
      ));
      this.canJoin = now <= joinCutoff && !!this.event?.inatProjectId;
      this.canJoinTeam = canStillJoinTeam(now, endTime, obsEndTime) &&
        !!this.event?.inatProjectId;
      this.endTimeCheckSub = interval(1000).subscribe(() => {
        const current = new Date();
        if (!this.hasResults && current > startTime) {
          this.hasResults = true;
        }
        this.updateTimer();
      });
    }

    await this.teamService.loadUserTeam(uid, slug);
    this.teamService.currentTeam
      .pipe(
        switchMap((team) => {
          this.team = team || undefined;
          this.teamStatus = teamState(team);
          this.hasTeam = this.teamStatus === 'has';
          if (team?.members?.length && this.event?.slug) {
            // Optimistic: assume the user can leave until stats prove
            // otherwise. Avoids flicker between rapid team emissions (e.g.
            // pending-write then server-confirm) that would otherwise hide
            // the button until the stats listener catches up.
            this.canLeaveTeam = true;
            return this.statsService.getStatsForUserIds(team.members, this.event.slug);
          }
          this.canLeaveTeam = false;
          this.teamMemberNames = new Map();
          return EMPTY;
        }),
        takeUntil(this.destroy$)
      )
      .subscribe((stats) => {
        const myStats = stats.find((s) => s.userId === uid);
        // Allow leave when user has no recorded observations. Treat missing
        // stats as zero (e.g. just-joined team before userStats listener has
        // emitted) so the button shows immediately.
        this.canLeaveTeam = (myStats?.observationCount ?? 0) === 0;

        // Map iNat login → iNat display name (the `user.name` field from
        // the iNat profile, captured at sync time). Skip empties so the
        // template's fallback to the login fires for users who haven't
        // recorded yet (no userName populated) or who never set a name on
        // iNat at all.
        const names = new Map<string, string>();
        for (const s of stats) {
          if (s.userId && s.userName) names.set(s.userId, s.userName);
        }
        this.teamMemberNames = names;
      });
  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
    this.endTimeCheckSub?.unsubscribe();
    this.messageIntervalSub?.unsubscribe();
  }

  formatDate() {
    if (!this.event?.startsAt) return '';
    return format(new Date(this.event.startsAt), 'do MMM yyyy');
  }

  /** Event Start = 30 minutes before the game start. */
  formatEventStart(): string {
    const start = this.eventService.startTime;
    if (!start) return '';
    const eventStart = new Date(start.getTime() - 30 * 60 * 1000);
    return format(eventStart, 'HH:mm, do MMMM yyyy');
  }

  /** Game start as a wall-clock time only — no date / year. e.g. "10:00". */
  formatGameStart(): string {
    const start = this.eventService.startTime;
    if (!start) return '';
    return format(start, 'HH:mm');
  }

  /**
   * Game duration as a short human-readable span ("90 mins", "1 hr 30 mins").
   * Derived from the difference between game start and end so we never
   * surface the explicit end time on the UI (per client request).
   */
  formatGameDuration(): string {
    const start = this.eventService.startTime;
    const end = this.eventService.endTime;
    if (!start || !end) return '';
    const totalMinutes = Math.max(0, Math.round((end.getTime() - start.getTime()) / 60000));
    if (totalMinutes < 60) {
      return `${totalMinutes} mins`;
    }
    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;
    if (minutes === 0) {
      return `${hours} ${hours === 1 ? 'hr' : 'hrs'}`;
    }
    return `${hours} ${hours === 1 ? 'hr' : 'hrs'} ${minutes} mins`;
  }

  /** Updates the live countdown shown below the welcome. */
  private updateTimer(): void {
    const now = new Date();
    const start = this.eventService.startTime;
    const end = this.eventService.endTime;
    if (!start || !end) {
      this.timerDisplay = 'Not scheduled';
      return;
    }
    if (now < start) {
      this.timerDisplay = 'Not started';
      return;
    }
    const remaining = end.getTime() - now.getTime();
    if (remaining <= 0) {
      this.timerDisplay = '0 mins';
      return;
    }
    const totalMins = Math.ceil(remaining / 60000);
    const hours = Math.floor(totalMins / 60);
    const mins = totalMins % 60;
    this.timerDisplay = hours > 0 ?
      `${hours} hrs ${String(mins).padStart(2, '0')} mins` :
      `${mins} mins`;
  }

  /** Fetches the participant's iNaturalist profile for the welcome message. */
  /** Public helper used by the template to resolve a member's display name. */
  public memberDisplayName(login: string): string {
    return this.teamMemberNames.get(login) ?? login;
  }

  private async loadProfile(uid: string): Promise<void> {
    try {
      if (!this.userService.userData) {
        await this.userService.getDetails(uid);
      }
      const token = this.userService.userData?.auth_token;
      if (!token) return;
      const inatUser = await this.inatAuthService.getiNatDetails(token);
      // Prefer the real name the user set on iNat (`name` field); fall back
      // to their `login` handle when they haven't filled it in. Matches the
      // same convention used on observation cards + leaderboard rows.
      const realName = typeof inatUser?.['name'] === 'string' && (inatUser['name'] as string).length > 0
        ? (inatUser['name'] as string)
        : null;
      this.username = realName ?? inatUser?.login;
      this.profilePic = inatUser?.['medium_user_icon_url'] ?? inatUser?.['user_icon_url'];
    } catch (err) {
      console.error('Could not load iNaturalist profile', err);
    }
  }

  /** Whole number within the allowed 0-20 range. */
  private isValidChildrenCount(count: number): boolean {
    return Number.isInteger(count) && count >= 0 && count <= 20;
  }

  /**
   * Tap on "Join the game" — open a dialog asking how many children the
   * participant is bringing, then proceed to join. The dialog stays open
   * until a valid 0-20 value is entered.
   */
  async promptChildrenCount(): Promise<void> {
    if (this.isJoiningGame) return;

    const alert = await this.alertController.create({
      header: 'Joining the event',
      message: 'How many children are coming with you? Enter a whole number between 0 and 20.',
      backdropDismiss: false,
      inputs: [
        {
          name: 'childrenCount',
          type: 'number',
          value: 0,
          min: 0,
          max: 20,
        },
      ],
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        {
          text: 'Join',
          handler: (data) => {
            const count = Number(data.childrenCount);
            if (!this.isValidChildrenCount(count)) {
              return false; // keep the dialog open until the value is valid
            }
            this.childrenCount = count;
            this.joinGame();
            return true;
          },
        },
      ],
    });

    await alert.present();
  }

  /**
   * Joins the event. A TEAM IS REQUIRED, and is chosen before anything is
   * written.
   *
   * Order matters and is not arbitrary. Firestore rules put `events/{slug}`
   * and `teams/{code}` under separate blocks with `appendedExactly`
   * predicates, so these cannot be one atomic client write. One of them
   * happens first and the other can fail. Team first, because the two failure
   * modes are not equal:
   *
   *   team, no membership:  harmless. The sync gate reads teams, so their
   *                          observations still count, and the event page
   *                          offers to finish the join.
   *   membership, no team:  this is the bug. Their records are dropped by
   *                          syncObservations and nothing says so.
   *
   * Creating a team before joining is allowed: `firestore.rules:150-162`
   * requires only that you own the doc and are its sole member, not that you
   * are already an event member. Checked, not assumed.
   */
  async joinGame(): Promise<void> {
    if (this.isJoiningGame) return;
    if (!this.isValidChildrenCount(this.childrenCount)) return;

    const uid = this.authService.getCurrentUserUid();
    if (!uid) {
      alert('You must be logged in to join a game.');
      return;
    }

    try {
      // Refetch when cache is empty OR when the cached uid doesn't match
      // the current auth uid (multi-account switch). Reading the stale
      // userData feeds the previous user's email / inat_user_id into
      // addToEvent, which then trips the Firestore rule
      // `appendedExactly(..., userDataDoc().email)` and denies the write.
      // Needed BEFORE the team step too, because creating a team writes the user's
      // inat_user_id and the same rule shape applies.
      if (!this.userService.userData || this.userService.userId !== uid) {
        await this.userService.getDetails(uid);
      }
    } catch (err) {
      console.error('[joinGame] could not load user details', err);
      alert('An error occurred while joining the event.');
      return;
    }

    if (!this.event || !this.userService.userData) {
      alert('An error occurred while joining the event.');
      return;
    }

    // The guard rail. Backing out here writes NOTHING: no membership, no
    // iNaturalist project join, so the event is exactly as it was.
    //
    // Skipped when a team is already held, which is the "Finish joining"
    // path: the team write landed last time and the membership write did not,
    // so asking them to pick a team again would be nonsense.
    if (this.teamStatus !== 'has') {
      const chose = await this.presentTeamModal('choose', true);
      if (!chose) return;
    }

    this.isJoiningGame = true;
    this.startRollingMessages();

    try {
      await this.inatDataService.refetchAPIToken();

      const projId = this.event.inatProjectId;
      if (projId) {
        const projects = await this.inatDataService.findProject(projId);
        if (projects?.length) {
          await this.inatDataService.setUserProject(projects[0].id);
        }
      }

      await this.eventService.addToEvent(
        this.event,
        this.userService.userData,
        uid,
        this.childrenCount
      );

      this.router.navigate(['/event', this.event.slug, 'team']);
    } catch (err) {
      // The team exists at this point; only the membership write failed. The
      // event page detects that on the next visit and offers to finish.
      console.error(err);
      alert('An error occurred while joining the event.');
    } finally {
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
    await this.presentTeamModal('choose');
  }

  /**
   * Opens the team modal and reports whether a team was actually chosen.
   *
   * The return value is the point. Both callers used to `await onDidDismiss()`
   * and throw the result away, so closing the modal was indistinguishable
   * from creating a team, which is how someone ends up registered with no
   * team and no records counting.
   *
   * @param mode which step the modal opens on
   * @param requireTeam true when this is a step inside joining an event
   * @return true when the user created or joined a team
   */
  private async presentTeamModal(
    mode: 'create' | 'join' | 'choose',
    requireTeam = false
  ): Promise<boolean> {
    if (!this.event) return false;
    const modal = await this.modalCtrl.create({
      component: TeamModalPage,
      componentProps: { mode, eventId: this.event.slug, requireTeam },
      cssClass: 'full-screen-modal',
      // Mid-join the only way out is the close button, which confirms first.
      backdropDismiss: !requireTeam,
    });
    await modal.present();
    const { data } = await modal.onDidDismiss();
    const uid = this.authService.getCurrentUserUid();
    if (uid && this.event?.slug) {
      await this.teamService.loadUserTeam(uid, this.event.slug);
    }
    return data?.action === 'created' || data?.action === 'joined';
  }

  /** Opens the event's linked iNaturalist project in a new tab. */
  openInatProject(): void {
    const projectId = this.event?.inatProjectId;
    if (!projectId) return;
    window.open(`https://www.inaturalist.org/projects/${projectId}`, '_blank', 'noopener');
  }

  async leaveTeam(): Promise<void> {
    if (!this.team || !this.event) return;
    const uid = this.authService.getCurrentUserUid();

    const alert = await this.alertController.create({
      header: 'Please confirm',
      message: 'Are you sure you want to leave the team?',
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        {
          text: 'Ok',
          handler: async () => {
            if (!this.team || !this.event) return;
            try {
              await this.teamService.removeUserFromTeam(uid, this.team.code, this.event.slug);
            } catch (error) {
              console.error('Failed to leave team:', error);
            }
          },
        },
      ],
    });

    await alert.present();
  }

  /**
   * Load the admin sync panel: is this user an admin, and if so how stale is
   * this event's data?
   */
  private async loadAdminSyncStatus(): Promise<void> {
    this.isAdmin = await this.authService.isAdmin();
    if (!this.isAdmin) return;

    // Status is loaded separately and its failure is NOT allowed to hide the
    // panel. Previously one catch covered both, so a denied status read looked
    // identical to "you are not an admin" — the panel simply vanished with no
    // way to tell which had happened. Forcing a sync does not depend on the
    // readout, so the button stays usable either way.
    try {
      await this.refreshSyncStatus();
    } catch (err) {
      this.syncStatusError = true;
      console.warn('[event-info] sync status unavailable', err);
    }
  }

  /** Last sync time + how many observations we actually hold for this event. */
  private async refreshSyncStatus(): Promise<void> {
    const slug = this.event?.slug;
    if (!slug) return;

    const stateSnap = await getDoc(doc(this.firestore, `eventSyncState/${slug}`));
    const lastSyncAt = stateSnap.data()?.['lastSyncAt'];
    this.syncLastSyncAt = lastSyncAt?.toDate ? lastSyncAt.toDate() : undefined;

    // Count rather than fetch — an event can hold hundreds of observations and
    // we only want the number.
    const countSnap = await getCountFromServer(
      query(collection(this.firestore, 'observations'), where('eventId', '==', slug)),
    );
    this.syncStoredObs = countSnap.data().count;
  }

  /**
   * Force a full re-sync of this event.
   *
   * The scheduler abandons past events once they are more than five days old
   * and have been fully synced once, so late uploads and late team joins
   * strand observations with no way back. This is the way back.
   */
  public async forceSync(): Promise<void> {
    const slug = this.event?.slug;
    if (!slug || this.syncRunning) return;

    this.syncRunning = true;
    try {
      const call = httpsCallable<{ eventSlug: string }, ForceSyncResult>(
        this.functions,
        'forceEventSync',
      );
      const res = await call({ eventSlug: slug });
      try {
        await this.refreshSyncStatus();
        this.syncStatusError = false;
      } catch {
        this.syncStatusError = true;
      }
      await this.showSyncToast(describeSync(res.data));
    } catch (err) {
      console.error('[event-info] forceEventSync failed', err);
      await this.showSyncToast('Sync failed — see console for details');
    } finally {
      this.syncRunning = false;
    }
  }

  private async showSyncToast(message: string): Promise<void> {
    const toast = await this.toastCtrl.create({ message, duration: 4000, position: 'top' });
    await toast.present();
  }
}
