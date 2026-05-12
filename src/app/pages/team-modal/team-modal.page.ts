import { Component, Input, inject } from '@angular/core';
import { AlertController, ModalController, ToastController } from '@ionic/angular';
import { AuthService } from 'src/app/services/auth/auth.service';
import { wordlist } from 'src/assets/data/wordlist';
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

  @Input() mode: 'create' | 'join' = 'create';
  @Input() eventId: string = '';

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
    this.step = this.mode === 'create' ? 2 : 3;

    const uid = this.authService.getCurrentUserUid();
    await this.teamService.loadUserTeam(uid, this.eventId);
    const current = this.teamService.currentTeam.getValue();
    this.userInTeam = !!current;
  }

  closeModal() {
    this.modalCtrl.dismiss();
  }

  async createTeam() {
    if (!this.teamName.trim() || this.isCreating) return;
    this.isCreating = true;
    this.joining = true;
    this.startRollingMessages();
    const uid = this.authService.getCurrentUserUid();
    const alreadyInTeam = await this.teamService.userAlreadyInTeam(uid, this.eventId);
    if (alreadyInTeam) {
      console.warn('User already in a team for this event');
      this.isCreating = false;
      this.stopRollingMessages();
      return;
    }

    const code = await this.generateUniqueJoinCode();
    if (!this.userService.userData?.inat_user_id) {
      alert("inat user not found. Please try again.");
      this.isCreating = false;
      this.joining = false;
      this.stopRollingMessages();
      return;
    }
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
    this.isCreating = false;
    this.joining = false;
    this.stopRollingMessages();
    this.step = 4;
  }

  async joinTeam() {
    if (!this.joinCode.trim() || this.isCreating) return;
    this.isCreating = true;

    this.joining = true;
    this.startRollingMessages();

    const uid = this.authService.getCurrentUserUid();
    const alreadyInTeam = await this.teamService.userAlreadyInTeam(uid, this.eventId);
    if (alreadyInTeam) {
      console.warn('User already in a team for this event');
      this.isCreating = false;
      return;
    }

    const joinCodeClean = this.joinCode.toLowerCase();
    const exists = await this.teamService.teamExists(joinCodeClean, this.eventId);

    if (!exists) {
      this.stopRollingMessages();
      const alert = await this.alertCtrl.create({
      header: 'Team not found',
      message: 'That team name cannot be found for this event. Please try again.',
      buttons: ['Ok'],
      });
      alert.present();
      this.step = 3;
      this.joining = false;
      this.isCreating = false;
      return;
    }

    if (!this.userService.userData?.inat_user_id) {
      this.stopRollingMessages();
      alert("inat user not found. Please try again.");
      this.joining = false;
      this.isCreating = false;
      return;
    }

    await this.teamService.addUserToTeam(
      uid,
      this.userService.userData.inat_user_id,
      joinCodeClean
    );
    await this.userService.addToTeam(joinCodeClean, this.eventId, uid);
    this.teamService.loadUserTeam(uid, this.eventId);

    this.stopRollingMessages();
    await this.modalCtrl.dismiss({ action: 'joined', joinCode: joinCodeClean });
    this.isCreating = false;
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
    let attempts = 0;
    while (attempts < 10) {
      const word1 = wordlist[Math.floor(Math.random() * wordlist.length)];
      const word2 = wordlist[Math.floor(Math.random() * wordlist.length)];
      const code = `${word1}-${word2}`.toLowerCase();

      const duplicate = await this.teamService.teamExists(code, this.eventId);
      if (!duplicate) return code;
      attempts++;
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
