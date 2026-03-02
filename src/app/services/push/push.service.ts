import { Injectable } from '@angular/core';
import { ActionPerformed, PushNotificationSchema, PushNotifications, Token } from '@capacitor/push-notifications';
import { UserService } from '../user/user.service';
import { AuthService } from '../auth/auth.service';
import { Capacitor } from '@capacitor/core';

@Injectable({
  providedIn: 'root'
})
export class PushService {

  constructor(
    private userService: UserService,
    private authService: AuthService
  ) { 
  }

  public init(): void {
    if (Capacitor.isNativePlatform()) {
      PushNotifications.checkPermissions();
      // On success, we should be able to receive notifications
      PushNotifications.addListener('registration',
        (token: Token) => {
          alert('Push registration success, token: ' + token.value);
          const userId = this.authService.getCurrentUserUid();
          /*this.userService.setDetails({
            pushToken: token.value
          }, userId);*/
        }
      );

      // Some issue with our setup and push will not work
      PushNotifications.addListener('registrationError',
        (error: any) => {
          alert('Error on registration: ' + JSON.stringify(error));
        }
      );

      // Show us the notification payload if the app is open on our device
      PushNotifications.addListener('pushNotificationReceived',
        (notification: PushNotificationSchema) => {
          alert('Push received: ' + JSON.stringify(notification));
        }
      );

      // Method called when tapping on a notification
      PushNotifications.addListener('pushNotificationActionPerformed',
        (notification: ActionPerformed) => {
          alert('Push action performed: ' + JSON.stringify(notification));
        }
      );
    }
  }

  public pushPermissions(): Promise<void> {
    if (Capacitor.isNativePlatform()) {
      return PushNotifications.requestPermissions().then(result => {
        if (result.receive === 'granted') {
          // Register with Apple / Google to receive push via APNS/FCM
          return PushNotifications.register();
        } else {
          // Show some error
          return Promise.reject('There was an issue granting push permissions');
        }
      });
    } else {
      console.log('request permission called on web');
      return Promise.resolve();
    }
  }
}
