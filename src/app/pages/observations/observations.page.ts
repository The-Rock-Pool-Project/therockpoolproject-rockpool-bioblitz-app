import { Component, OnInit, OnDestroy, inject } from '@angular/core';
import { ModalController } from '@ionic/angular';
import { DiscoveryFlowPage } from '../discovery-flow/discovery-flow.page';
import { EventService } from 'src/app/services/event/event.service';
import { TeamService } from 'src/app/services/team/team.service';
import { ActivatedRoute } from '@angular/router';
import { AppEvent } from 'src/app/models/event-domain';
import { Subscription } from 'rxjs';
import { InatDataService } from 'src/app/services/inat-data/inat-data.service';

type SortBy = 'time' | 'name' | 'score' | 'recorder';

interface ObservationGroup {
  teamName: string | null;
  observations: any[];
}


@Component({
    selector: 'app-observations',
    templateUrl: './observations.page.html',
    styleUrls: ['./observations.page.scss'],
    standalone: false
})
export class ObservationsPage implements OnInit, OnDestroy {
  private modalCtrl = inject(ModalController);
  private eventService = inject(EventService);
  private teamService = inject(TeamService);
  private route = inject(ActivatedRoute);
  private inatDataService = inject(InatDataService);

  event: AppEvent | undefined;

  // Filter state.
  filterTeam = 'all';
  groupByTeam = false;
  sortBy: SortBy = 'time';

  // Displayed list — a single group when ungrouped, one per team when grouped.
  groups: ObservationGroup[] = [];

  // Teams for the "Filter by team" dropdown options.
  teams: any[] = [];

  private rawObservations: any[] = [];
  private teamNames = new Map<string, string>();
  private obsSub?: Subscription;

  async ngOnInit() {
    const slug = this.route.snapshot.paramMap.get('event');
    if (slug) {
      this.event = await this.eventService.getCurrentEvent(slug);
    }
    if (!this.event?.slug) return;

    const teams = await this.teamService.getTeams(this.event.slug);
    this.teams = teams;
    for (const t of teams) {
      this.teamNames.set(t.code, t.teamName);
    }

    this.obsSub = this.inatDataService
      .getFirebaseObservationsByEvent(this.event.slug)
      .subscribe((obs) => {
        this.rawObservations = obs ?? [];
        this.rebuild();
      });
  }

  ngOnDestroy(): void {
    this.obsSub?.unsubscribe();
  }

  /** Re-applies the current sort + grouping when a filter control changes. */
  onFilterChange(): void {
    this.rebuild();
  }

  /** Recomputes `groups` from the raw observations + current filter state. */
  private rebuild(): void {
    const filtered = this.filterTeam === 'all'
      ? this.rawObservations
      : this.rawObservations.filter((o) => o?.teamId === this.filterTeam);
    const sorted = [...filtered].sort(this.comparator());

    if (!this.groupByTeam) {
      this.groups = [{ teamName: null, observations: sorted }];
      return;
    }

    const byTeam = new Map<string, any[]>();
    for (const obs of sorted) {
      const code = obs?.teamId || '';
      if (!byTeam.has(code)) byTeam.set(code, []);
      byTeam.get(code)!.push(obs);
    }
    this.groups = [...byTeam.entries()]
      .map(([code, observations]) => ({
        teamName: this.teamNames.get(code) || 'No team',
        observations,
      }))
      .sort((a, b) => a.teamName.localeCompare(b.teamName));
  }

  private comparator(): (a: any, b: any) => number {
    switch (this.sortBy) {
      case 'name':
        return (a, b) => (a?.name || '').localeCompare(b?.name || '');
      case 'score':
        return (a, b) => (b?.score || 0) - (a?.score || 0);
      case 'recorder':
        return (a, b) => (a?.userId || '').localeCompare(b?.userId || '');
      case 'time':
      default:
        return (a, b) => this.obsTime(b) - this.obsTime(a);
    }
  }

  openINatApp() {
    const userAgent = navigator.userAgent || navigator.vendor;

    if (/android/i.test(userAgent)) {
      // Android deep link via intent
      window.location.href =
        'intent://observations#Intent;package=org.inaturalist.android;end;';
    } else if (/iPad|iPhone|iPod/.test(userAgent) && typeof (window as any).MSStream === 'undefined') {
      window.location.href = 'https://apps.apple.com/gb/app/inaturalist-classic/id421397028';
    } else {
      // Desktop
      window.open('https://www.inaturalist.org/observations', '_blank');
    }
  }

  async openDiscoveryFlow() {
    const modal = await this.modalCtrl.create({
      component: DiscoveryFlowPage,
      cssClass: 'full-screen-modal',
    });
    await modal.present();

    const { data } = await modal.onDidDismiss();
    if (data?.completed) {
    }
  }

  /**
   * Milliseconds for an observation's timestamp — tolerant of Firestore
   * Timestamps, `{ seconds }` shapes, and plain Date / ISO values.
   */
  private obsTime(o: any): number {
    const t = o?.timestamp;
    if (!t) return 0;
    if (typeof t.toMillis === 'function') return t.toMillis();
    if (typeof t.seconds === 'number') return t.seconds * 1000;
    return new Date(t).getTime();
  }
}
