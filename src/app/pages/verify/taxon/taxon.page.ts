import { Component, OnDestroy, OnInit, inject } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { Subject } from 'rxjs';
import { takeUntil } from 'rxjs/operators';
import { CATEGORIES } from 'src/app/constants/taxa.constants';
import { FbEvent } from 'src/app/models/event';
import { FirebaseObservation } from 'src/app/models/firebase-observation.model';
import { EventService } from 'src/app/services/event/event.service';
import { InatDataService } from 'src/app/services/inat-data/inat-data.service';

@Component({
    selector: 'app-taxon',
    templateUrl: './taxon.page.html',
    styleUrls: ['./taxon.page.scss'],
    standalone: false
})
export class TaxonPage implements OnInit, OnDestroy {
  private route = inject(ActivatedRoute);
  private inatDatService = inject(InatDataService);
  private eventService = inject(EventService);


  public observations: FirebaseObservation[] = [];
  private event: FbEvent | undefined;
  public taxonName: string = '';
  private destroy$ = new Subject<void>();
  private visibilityHandler?: () => void;

  async ngOnInit() {
    const taxon = this.route.snapshot.paramMap.get('taxon');
    const eventId = this.route.snapshot.paramMap.get('event');
    if (!taxon || !eventId) return;
    const taxonCat = CATEGORIES.find((cat) => cat.slug == taxon);
    if (taxonCat) this.taxonName = taxonCat?.name;
    const taxonIds = taxonCat?.taxonIds;
    this.event = await this.eventService.getFBEvent(eventId);
    this.inatDatService.obsWatchByProp('eventId', eventId)
      .pipe(takeUntil(this.destroy$))
      .subscribe(async () => {
        if (this.event && this.event.inatIds.length)
        this.observations = await this.inatDatService.getObservations(this.event.inatIds, this.eventService.startTime, this.eventService.obsEndTime, taxonIds);
      })
    this.visibilityHandler = async () => {
      if (document.visibilityState === 'visible' && this.event && this.event.inatIds.length) {
        this.observations = await this.inatDatService.getObservations(this.event.inatIds, this.eventService.startTime, this.eventService.obsEndTime, taxonIds);
      }
    };
    document.addEventListener('visibilitychange', this.visibilityHandler);
  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
    if (this.visibilityHandler) {
      document.removeEventListener('visibilitychange', this.visibilityHandler);
      this.visibilityHandler = undefined;
    }
  }

}
