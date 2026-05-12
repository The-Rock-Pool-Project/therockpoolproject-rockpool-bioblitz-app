import { Component, Input } from '@angular/core';

@Component({
    selector: 'app-score-head',
    templateUrl: './score-head.component.html',
    styleUrls: ['./score-head.component.scss'],
    standalone: false
})
export class ScoreHeadComponent {

  @Input() public withPotential: boolean = false;
  @Input() public isGuide: boolean = false;

}
