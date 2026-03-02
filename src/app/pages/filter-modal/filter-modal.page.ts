import { Component, Input, OnInit } from '@angular/core';
import { ModalController } from '@ionic/angular';
import { CATEGORIES } from 'src/app/constants/taxa.constants';

@Component({
  selector: 'app-filter-modal',
  templateUrl: './filter-modal.page.html',
  styleUrls: ['./filter-modal.page.scss'],
})
export class FilterModalPage implements OnInit {
  @Input() selectedSlug: string | null = null;
  public categories = CATEGORIES;
  public selected: string | null = null;

  constructor(private modalCtrl: ModalController) {}

  ngOnInit(): void {
    this.selected = this.selectedSlug;
  }

  toggleCategory(slug: string) {
    if (this.selected === slug) {
      this.selected = null;
    } else {
      this.selected = slug;
    }
  }

  isSelected(slug: string): boolean {
    return this.selected === slug;
  }

  applyFilter() {
    this.modalCtrl.dismiss({ slug: this.selected });
  }

  clearFilter() {
    this.selected = null;
    this.modalCtrl.dismiss({ slug: null });
  }

  closeModal() {
    this.modalCtrl.dismiss();
  }
}
