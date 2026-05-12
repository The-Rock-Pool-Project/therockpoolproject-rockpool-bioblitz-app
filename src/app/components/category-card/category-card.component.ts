import { Component, Input } from '@angular/core';
import { Category } from 'src/app/models/category.model';

@Component({
    selector: 'app-category-card',
    templateUrl: './category-card.component.html',
    styleUrls: ['./category-card.component.scss'],
    standalone: false
})
export class CategoryCardComponent {

  @Input() public category: Category | null = null;
  @Input() public selected: boolean = false;

}
