import { Component, Input } from '@angular/core';

@Component({
    selector: 'app-points-circle',
    templateUrl: './points-circle.component.html',
    styleUrls: ['./points-circle.component.scss'],
    standalone: false
})
export class PointsCircleComponent {

  @Input() public score: number = 0;
  @Input() public disabled: boolean = false;

}
