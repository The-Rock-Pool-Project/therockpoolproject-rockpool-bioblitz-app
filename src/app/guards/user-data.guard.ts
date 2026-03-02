import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from '../services/auth/auth.service';
import { UserService } from '../services/user/user.service';
import { mergeMap, skipWhile } from 'rxjs';

export const userDataGuard: CanActivateFn = (route, state) => {
  const authService = inject(AuthService);
  const userService = inject(UserService);
  const router = inject(Router);
  return authService.authState.pipe(
    skipWhile((data) => !data),
    mergeMap(() => {
        const userId = authService.getCurrentUserUid();
        return userService.getDetails(userId).then((data) => {
          if (!data?.auth_token) {
            router.navigate(['/landing']);
            return false;
          } else if (!data.api_token) {
            router.navigate(['/landing']);
            return false;
          }
          return true;
        })
    })
  )
};
