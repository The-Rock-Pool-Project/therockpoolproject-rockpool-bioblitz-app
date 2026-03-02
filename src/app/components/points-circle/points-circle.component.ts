import { Component, Input, OnInit } from '@angular/core';

@Component({
  selector: 'app-points-circle',
  templateUrl: './points-circle.component.html',
  styleUrls: ['./points-circle.component.scss'],
})
export class PointsCircleComponent  implements OnInit {

  @Input() public score: number = 0;
  @Input() public disabled: boolean = false;

  constructor() { }

  ngOnInit() {}

}
