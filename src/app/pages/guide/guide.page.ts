import { AfterViewInit, Component, OnInit, ViewChild, inject } from '@angular/core';
import { InfiniteScrollCustomEvent, IonInfiniteScroll, ModalController } from '@ionic/angular';
import { ActivatedRoute } from '@angular/router';
import { InatDataService } from 'src/app/services/inat-data/inat-data.service';
import { EventService } from 'src/app/services/event/event.service';
import { FilterModalPage } from '../filter-modal/filter-modal.page';
import {
  CATEGORIES,
  GUIDE_TAXON_IDS
} from 'src/app/constants/taxa.constants';
import { Taxonomy } from 'src/app/models/inat';
import { calculateScore } from 'src/app/utils/scoring.utils';

@Component({
    selector: 'app-guide',
    templateUrl: './guide.page.html',
    styleUrls: ['./guide.page.scss'],
    standalone: false
})
export class GuidePage implements OnInit, AfterViewInit {
  private inatDataService = inject(InatDataService);
  private modalCtrl = inject(ModalController);
  private eventService = inject(EventService);
  private route = inject(ActivatedRoute);

  public displayedTaxa: Taxonomy[] = [];
  public selectedSlug: string | null = null;
  currentPage = 1;
  isLoading = true;
  allDataLoaded = false;
  @ViewChild('infinite') infinite!: IonInfiniteScroll;

  ngOnInit() {

    const slug = this.route.snapshot.paramMap.get('event');
    if (slug) {
      this.eventService.getCurrentEvent(slug);
    }
  }

  ngAfterViewInit(): void {
    console.log('init');
    this.getData(true);
  }

  async getData(reset = false) {
    if (reset) {
      this.currentPage = 1;
      this.allDataLoaded = false;
      this.displayedTaxa = [];
    }
    this.isLoading = true;
    let ids = GUIDE_TAXON_IDS;
    if (this.selectedSlug) {
      const cat = CATEGORIES.find(c => c.slug === this.selectedSlug);
      if (cat) ids = cat.idList;
    }

    try {
      console.log('fetching taxa', this.selectedSlug, ids);
      const newData = await this.inatDataService.getUkTaxa(
        this.currentPage,
        ids
      );

      if (!newData.length) {
        this.allDataLoaded = true;
      } else {
        const processed = newData.map(taxon => ({
          ...taxon,
          display_name:
            taxon.preferred_common_name ||
            taxon.iconic_taxon_name ||
            'Unknown'
        }));
        this.displayedTaxa = [...this.displayedTaxa, ...processed];
      }
    } catch (err) {
      console.error('Error fetching UK taxa:', err);
    } finally {
      this.isLoading = false;
    }
  }

  async openFilter() {
    const modal = await this.modalCtrl.create({
      component: FilterModalPage,
      componentProps: { selectedSlug: this.selectedSlug },
      cssClass: 'full-screen-modal',
    });

    await modal.present();
    const { data } = await modal.onWillDismiss();

    if (data?.slug !== undefined) {
      this.selectedSlug = data.slug;
      this.infinite.disabled = true;
      await this.getData(true);
      this.infinite.disabled = false;
    }
  }

  async loadMore(event: InfiniteScrollCustomEvent) {
    if (this.allDataLoaded) {
      event.target.disabled = true;
      return;
    }

    this.currentPage++;
    console.log('loading more');
    await this.getData();
    setTimeout(async() => {
      await event.target.complete();
    }, 500);
  }

  protected readonly calculateScore = calculateScore;
}
