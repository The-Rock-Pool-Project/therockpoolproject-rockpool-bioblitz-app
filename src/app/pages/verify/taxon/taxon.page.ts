import { Component, OnInit } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { App } from '@capacitor/app';
import { CATEGORIES } from 'src/app/constants/taxa.constants';
import { FbEvent, WebflowEvent } from 'src/app/models/event';
import { FirebaseObservation } from 'src/app/models/firebase-observation.model';
import { EventService } from 'src/app/services/event/event.service';
import { InatDataService } from 'src/app/services/inat-data/inat-data.service';

@Component({
  selector: 'app-taxon',
  templateUrl: './taxon.page.html',
  styleUrls: ['./taxon.page.scss'],
})
export class TaxonPage implements OnInit {

  public observations: FirebaseObservation[] = [];
  private event: FbEvent | undefined;
  public taxonName: string = '';

  constructor(
    private route: ActivatedRoute,
    private inatDatService: InatDataService,
    private eventService: EventService
  ) {}
  
  async ngOnInit() {
    const taxon = this.route.snapshot.paramMap.get('taxon');
    const eventId = this.route.snapshot.paramMap.get('event');
    if (!taxon || !eventId) return;
    const taxonCat = CATEGORIES.find((cat) => cat.slug == taxon);
    if (taxonCat) this.taxonName = taxonCat?.name;
    const taxonIds = taxonCat?.taxonIds;
    this.event = await this.eventService.getFBEvent(eventId);
    this.inatDatService.obsWatchByProp('eventId', eventId).subscribe(async () => {
      if (this.event && this.event.inatIds.length)
      this.observations = await this.inatDatService.getObservations(this.event.inatIds, this.eventService.startTime, this.eventService.obsEndTime, taxonIds);
    })
    App.addListener('appStateChange', async (state) => {
      if (state.isActive && this.event && this.event.inatIds.length) {
        this.observations = await this.inatDatService.getObservations(this.event.inatIds, this.eventService.startTime, this.eventService.obsEndTime, taxonIds);
      }
    })
  }

}
