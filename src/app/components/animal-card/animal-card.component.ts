import { Component, Input } from '@angular/core';
import { AnimalMatch } from 'src/app/models/animal-match.model';

@Component({
    selector: 'app-animal-card',
    templateUrl: './animal-card.component.html',
    styleUrls: ['./animal-card.component.scss'],
    standalone: false
})
export class AnimalCardComponent {
  @Input() animal!: AnimalMatch;
  @Input() isSelected: boolean = false;
}
