import { CanActivateFn, Router } from '@angular/router';
import { inject } from '@angular/core';
import { AuthService } from '../services/auth/auth.service';
import { MemberService } from '../services/member/member.service';
import { environment } from 'src/environments/environment';

/**
 * Post-OAuth gate. Allows the route only if the signed-in user has a
 * `members/{uid}` doc; otherwise redirects to /register. Bypassed in fake
 * mode so dev/mock flows skip the gate.
 *
 * Apply AFTER `AuthGuard` (which ensures the user is signed in). If the
 * Firebase auth state is unexpectedly missing here, redirect to landing.
 */
export const memberGuard: CanActivateFn = async () => {
  if (environment.isFake) return true;

  const auth = inject(AuthService);
  const memberService = inject(MemberService);
  const router = inject(Router);

  const user = auth.getCurrentUser();
  if (!user) {
    router.navigate(['/landing']);
    return false;
  }

  const ok = await memberService.hasMemberRecord(user.uid);
  if (ok) return true;

  router.navigate(['/register']);
  return false;
};
