import { Component, Input, OnInit } from '@angular/core';
import { TeamStats, UserStats } from 'src/app/models/stats.model';

@Component({
    selector: 'app-score-row',
    templateUrl: './score-row.component.html',
    styleUrls: ['./score-row.component.scss'],
    standalone: false
})
export class ScoreRowComponent implements OnInit {
  @Input() stat!: UserStats;
  @Input() index: number = 0;
  @Input() joint: boolean = false;
  @Input() withPotential: boolean = false;

  public isCurrentUser = false;

  ngOnInit() {
    const currentUserId = localStorage.getItem('userId');
    this.isCurrentUser = this.stat.userId === currentUserId;
  }
}
