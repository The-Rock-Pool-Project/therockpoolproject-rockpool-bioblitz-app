import { Component, Input, OnInit } from '@angular/core';

@Component({
  selector: 'app-score-head',
  templateUrl: './score-head.component.html',
  styleUrls: ['./score-head.component.scss'],
})
export class ScoreHeadComponent  implements OnInit {

  @Input() public withPotential: boolean = false;
  @Input() public isGuide: boolean = false;

  constructor() { }

  ngOnInit() {}

}
