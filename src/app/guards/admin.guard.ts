import { CanActivateFn, Router } from '@angular/router';
import { inject } from '@angular/core';
import { AuthService } from '../services/auth/auth.service';
import { environment } from 'src/environments/environment';

// Route guard: blocks non-admin users from /scoring-demo. Reads Firebase custom
// claim `admin === true`. In fake mode (local dev), bypasses the check.
export const adminGuard: CanActivateFn = async () => {
  if (environment.isFake) return true;

  const auth = inject(AuthService);
  const router = inject(Router);

  const user = auth.getCurrentUser();
  if (!user) {
    router.navigate(['/landing']);
    return false;
  }

  const token = await user.getIdTokenResult(true);
  if (token.claims['admin'] === true) return true;

  router.navigate(['/']);
  return false;
};
