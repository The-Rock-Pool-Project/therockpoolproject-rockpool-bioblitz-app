import { Component, Input, inject } from '@angular/core';
import { Router } from '@angular/router';
import { AlertController, ModalController, ToastController } from '@ionic/angular';
import { AuthService } from 'src/app/services/auth/auth.service';
import { TeamService } from 'src/app/services/team/team.service';
import { UserService } from 'src/app/services/user/user.service';

@Component({
    selector: 'app-team-modal',
    templateUrl: './team-modal.page.html',
    styleUrls: ['./team-modal.page.scss'],
    standalone: false
})
export class TeamModalPage {
  private modalCtrl = inject(ModalController);
  private authService = inject(AuthService);
  private teamService = inject(TeamService);
  private userService = inject(UserService);
  private toastCtrl = inject(ToastController);
  private alertCtrl = inject(AlertController);
  private router = inject(Router);

  @Input() mode: 'create' | 'join' | 'choose' = 'choose';
  @Input() eventId: string = '';

  /**
   * True when this modal is a step inside joining an event rather than a
   * standalone visit.
   *
   * Changes two things, both about not stranding the caller mid-join:
   * closing asks for confirmation, and finishing does not navigate away —
   * `joinGame()` still has the membership write to do.
   */
  @Input() requireTeam = false;

  step = 1;
  teamName = '';
  joinCode = '';
  isCreating = false;

  userInTeam = false;
  copied = false;

  joining = false;
  currentMessage = '';
  messageIndex = 0;
  messageInterval: any;

  joiningMessages = [
    'Getting your team badge...',
    'Wading through the rock pools...',
    'Finding your sea squad...',
    'Calling in the crabs...',
    'Loading your adventure...',
  ];

  async ionViewWillEnter() {
    this.step = this.mode === 'create' ? 2 : this.mode === 'join' ? 3 : 1;

    const uid = this.authService.getCurrentUserUid();
    await this.teamService.loadUserTeam(uid, this.eventId);
    const current = this.teamService.currentTeam.getValue();
    this.userInTeam = !!current;
  }

  chooseCreate() {
    this.mode = 'create';
    this.step = 2;
  }

  chooseJoin() {
    this.mode = 'join';
    this.step = 3;
  }

  /**
   * Dismisses with NO data, which the caller reads as "no team chosen".
   *
   * Inside a join this abandons the whole thing, so it confirms first — the
   * modal is dismissible by backdrop and hardware back as well as this
   * button, and a stray tap should not silently drop someone out of an event
   * they meant to enter. The button itself stays: a screen with no way out is
   * worse than a teamless user.
   */
  async closeModal() {
    if (this.requireTeam && !(await this.confirmAbandonJoin())) return;
    this.modalCtrl.dismiss();
  }

  /**
   * @return true when the user confirmed they want to stop joining
   */
  private async confirmAbandonJoin(): Promise<boolean> {
    const alert = await this.alertCtrl.create({
      header: 'Leave without a team?',
      message:
        'You need a team to take part. Without one your records won\'t count ' +
        'towards the event.',
      backdropDismiss: false,
      buttons: [
        { text: 'Keep going', role: 'cancel' },
        { text: 'Leave', role: 'destructive' },
      ],
    });
    await alert.present();
    const { role } = await alert.onDidDismiss();
    return role === 'destructive';
  }

  async closeSuccessDialog() {
    await this.modalCtrl.dismiss({ action: 'created', joinCode: this.joinCode });
    // Mid-join the caller is still mid-flight; navigating here would drop it
    // after the team was written but before membership was.
    if (this.eventId && !this.requireTeam) {
      this.router.navigate(['/event', this.eventId, 'event-info']);
    }
  }

  async createTeam() {
    if (!this.teamName.trim() || this.isCreating) return;
    this.isCreating = true;
    this.joining = true;
    this.startRollingMessages();

    try {
      const uid = this.authService.getCurrentUserUid();
      const alreadyInTeam = await this.teamService.userAlreadyInTeam(uid, this.eventId);
      if (alreadyInTeam) {
        await this.showError('You are already in a team for this event.');
        return;
      }

      // Belt-and-braces against a stale UserService cache after an
      // account switch: if the cached uid doesn't match the current auth
      // uid, refetch before reading inat_user_id. Otherwise team creation
      // writes the previous user's inat id and the Firestore rule
      // `inatUsers[0] == userDataDoc().inat_user_id` denies the create.
      if (!this.userService.userData || this.userService.userId !== uid) {
        await this.userService.getDetails(uid);
      }

      if (!this.userService.userData?.inat_user_id) {
        await this.showError('iNat user not found. Please sign in again and retry.');
        return;
      }

      const code = await this.generateUniqueJoinCode();
      await this.teamService.addTeam(
        this.teamName,
        code,
        this.eventId,
        uid,
        this.userService.userData.inat_user_id
      );
      await this.userService.addToTeam(code, this.eventId, uid);
      this.teamService.loadUserTeam(uid, this.eventId);
      this.joinCode = code;
      this.step = 4;
    } catch (err) {
      console.error('[createTeam] failed', err);
      await this.showError('Could not create team. Please try again.');
    } finally {
      this.isCreating = false;
      this.joining = false;
      this.stopRollingMessages();
    }
  }

  async joinTeam() {
    if (!this.joinCode.trim() || this.isCreating) return;
    this.isCreating = true;
    this.joining = true;
    this.startRollingMessages();

    let dismissed = false;
    try {
      const uid = this.authService.getCurrentUserUid();
      const alreadyInTeam = await this.teamService.userAlreadyInTeam(uid, this.eventId);
      if (alreadyInTeam) {
        await this.showError('You are already in a team for this event.');
        return;
      }

      const joinCodeClean = this.joinCode.trim();
      const exists = await this.teamService.teamExists(joinCodeClean, this.eventId);
      if (!exists) {
        await this.showError('That join code cannot be found for this event. Please try again.');
        this.step = 3;
        return;
      }

      // Same account-switch guard as createTeam — see the comment there.
      if (!this.userService.userData || this.userService.userId !== uid) {
        await this.userService.getDetails(uid);
      }

      if (!this.userService.userData?.inat_user_id) {
        await this.showError('iNat user not found. Please sign in again and retry.');
        return;
      }

      await this.teamService.addUserToTeam(
        uid,
        this.userService.userData.inat_user_id,
        joinCodeClean,
        this.eventId
      );
      await this.userService.addToTeam(joinCodeClean, this.eventId, uid);
      this.teamService.loadUserTeam(uid, this.eventId);

      this.stopRollingMessages();
      this.isCreating = false;
      this.joining = false;
      dismissed = true;
      await this.modalCtrl.dismiss({ action: 'joined', joinCode: joinCodeClean });
    } catch (err) {
      console.error('[joinTeam] failed', err);
      await this.showError('Could not join team. Please try again.');
    } finally {
      if (!dismissed) {
        this.isCreating = false;
        this.joining = false;
        this.stopRollingMessages();
      }
    }
  }

  private async showError(message: string) {
    const alert = await this.alertCtrl.create({
      header: 'Something went wrong',
      message,
      buttons: ['Ok'],
    });
    await alert.present();
  }

  startRollingMessages() {
    this.messageIndex = 0;
    this.currentMessage = this.joiningMessages[this.messageIndex];
    this.messageInterval = setInterval(() => {
      this.messageIndex = (this.messageIndex + 1) % this.joiningMessages.length;
      this.currentMessage = this.joiningMessages[this.messageIndex];
    }, 2000);
  }

  stopRollingMessages() {
    clearInterval(this.messageInterval);
    this.messageInterval = null;
  }

  async generateUniqueJoinCode(): Promise<string> {
    for (let attempt = 0; attempt < 10; attempt++) {
      const buf = new Uint32Array(1);
      crypto.getRandomValues(buf);
      const code = String(buf[0] % 10000).padStart(4, '0');
      const duplicate = await this.teamService.teamExists(code, this.eventId);
      if (!duplicate) return code;
    }
    throw new Error('Failed to generate a unique join code after 10 attempts');
  }

  public async copy() {
    try {
      await navigator.clipboard.writeText(this.joinCode);
      this.copied = true;
      const toast = await this.toastCtrl.create({
        message: 'Join code copied!',
        duration: 1500,
        position: 'top',
        cssClass: 'toast-from-top'
      });
      await toast.present();
    } catch {
      const toast = await this.toastCtrl.create({
        message: 'Copy failed—please try again.',
        color: 'danger',
        duration: 1500,
        position: 'top',
        cssClass: 'toast-from-top'
      });
      await toast.present();
    }
  }
}
