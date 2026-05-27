import { Component, Input } from '@angular/core';
import { TeamStats } from 'src/app/models/stats.model';

@Component({
    selector: 'app-team-row',
    templateUrl: './team-row.component.html',
    styleUrls: ['./team-row.component.scss'],
    standalone: false
})
export class TeamRowComponent {
  @Input() stat!: TeamStats & { teamName?: string };
  @Input() index: number = 0;
  @Input() joint: boolean = false;
  @Input() withPotential: boolean = false;
}
