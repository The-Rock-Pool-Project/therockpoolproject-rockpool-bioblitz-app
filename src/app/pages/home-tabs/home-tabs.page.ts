import { Component, OnDestroy, OnInit, inject } from '@angular/core';
import { Subscription } from 'rxjs';
import { environment } from 'src/environments/environment';

import { AuthService } from 'src/app/services/auth/auth.service';

@Component({
    selector: 'app-home-tabs',
    templateUrl: './home-tabs.page.html',
    styleUrls: ['./home-tabs.page.scss'],
    standalone: false
})
export class HomeTabsPage implements OnInit, OnDestroy {
  private authService = inject(AuthService);

  /**
   * TEMP: the tab bar is admin-only while Achievements and Hubs are being
   * finished. Everyone else gets the event list with no bar.
   *
   * Cosmetic only. The routes are untouched, so /home/me and /home/hubs still
   * load if hit directly; anything sensitive on those pages keeps its own
   * check. Backed by `admins/{uid}`, same as every other admin panel here.
   */
  public showTabs = false;

  private authSub?: Subscription;

  public ngOnInit(): void {
    // Re-checked on every auth change. The shell is built once per visit to
    // /home, so signing in or out in the same tab would otherwise leave the
    // bar in whatever state it was at construction.
    this.authSub = this.authService.authState.subscribe(() => {
      void this.checkAdmin();
    });
  }

  public ngOnDestroy(): void {
    this.authSub?.unsubscribe();
  }

  private async checkAdmin(): Promise<void> {
    // Fake mode has no real user, and adminGuard waves it through too, so
    // local dev keeps all three tabs.
    if (environment.isFake) {
      this.showTabs = true;
      return;
    }

    try {
      this.showTabs = await this.authService.isAdmin();
    } catch (err) {
      // Logged so "not an admin" can be told apart from a failed read.
      console.warn('[home-tabs] admin check failed; hiding the tab bar', err);
      this.showTabs = false;
    }
  }
}
