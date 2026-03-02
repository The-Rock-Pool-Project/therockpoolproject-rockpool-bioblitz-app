import { Component, OnInit } from '@angular/core';
import { Router } from '@angular/router';
import { PushService } from 'src/app/services/push/push.service';
import { AlertController } from '@ionic/angular';

@Component({
  selector: 'app-push',
  templateUrl: './push.page.html',
  styleUrls: ['./push.page.scss'],
})
export class PushPage implements OnInit {

  constructor(
    private pushService: PushService,
    private router: Router,
    private alertCtrl: AlertController
  ) { }

  ngOnInit() {
  }

  public requestPush(): void {
    this.pushService.pushPermissions().then(() => {
      this.router.navigate(['/dashboard']);
    }).catch(async (err) => {
      const alert: HTMLIonAlertElement = await this.alertCtrl.create({
        header: 'Error',
        message: err,
        buttons: [
          {
            text: 'Ok',
            handler: () => {
              this.router.navigate(['/dashboard']);
            }
          }
        ]
      });
      alert.present();
    })
  }

}
