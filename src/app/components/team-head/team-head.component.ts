import { Component, Input } from '@angular/core';

@Component({
  selector: 'app-team-head',
  templateUrl: './team-head.component.html',
  styleUrls: ['./team-head.component.scss']
})
export class TeamHeadComponent {
  @Input() withPotential: boolean = false;
}
