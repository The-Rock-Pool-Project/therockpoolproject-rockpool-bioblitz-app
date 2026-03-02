import { Component, Input, OnInit } from '@angular/core';
import { Category } from 'src/app/models/category.model';

@Component({
  selector: 'app-category-card',
  templateUrl: './category-card.component.html',
  styleUrls: ['./category-card.component.scss'],
})
export class CategoryCardComponent  implements OnInit {

  @Input() public category: Category | null = null;
  @Input() public selected: boolean = false;

  constructor() { }

  ngOnInit() {}

}
