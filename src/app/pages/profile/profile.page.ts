import { Component, OnInit } from '@angular/core';
import { AuthService } from 'src/app/services/auth/auth.service';
import { UserService } from 'src/app/services/user/user.service';
import { AlertController, LoadingController } from '@ionic/angular';
import { Router } from '@angular/router';
import { Browser } from '@capacitor/browser';
import { UserData } from 'src/app/models/user';

@Component({
  selector: 'app-profile',
  templateUrl: './profile.page.html',
  styleUrls: ['./profile.page.scss'],
})
export class ProfilePage implements OnInit {

  public user: UserData | undefined;

  constructor(
    private userService: UserService,
    private authService: AuthService,
    private alertCtrl: AlertController,
    private loadingCtrl: LoadingController,
    private router: Router
  ) {

  }

  async ngOnInit() {
    this.user = await this.userService.getDetails(this.authService.getCurrentUserUid());
  }

  public openLink(url: string) {
    Browser.open({
      url: url,
    })
  }

  public async logout(): Promise<void> {
    await this.authService.logout();
    this.router.navigate(['/landing'], {replaceUrl: true});
  }


  public async removeAccount(): Promise<void> {
    const alert = await this.alertCtrl.create({
      header: 'Are you sure?',
      message:
        'All your data will be permanently deleted. This cannot be undone.',
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        {
          text: 'Confirm',
          handler: async () => {
            const loader = await this.loadingCtrl.create({
              message: 'Removing account…',
            });
            await loader.present();

            try {
              await this.authService.deleteAccount();
              await this.authService.logout();
              await loader.dismiss();
              this.router.navigate(['/landing'], { replaceUrl: true });
            } catch (err) {
              console.error('Error removing account', err);
              await loader.dismiss();
              (await this.alertCtrl.create({
                header: 'Error',
                message: 'Could not delete account. Please try again.',
                buttons: ['OK'],
              })).present();
            }
          },
        },
      ],
    });
    await alert.present();
  }
}
