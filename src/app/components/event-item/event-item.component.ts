import { Component, Input, OnInit } from '@angular/core';
import moment from 'moment';
import { AppEvent } from 'src/app/models/event-domain';

@Component({
  selector: 'app-event-item',
  templateUrl: './event-item.component.html',
  styleUrls: ['./event-item.component.scss'],
})
export class EventItemComponent implements OnInit {

  @Input() public event!: AppEvent;

  constructor() { }

  ngOnInit() {}

  public formatDate() {
    return moment(this.event.startsAt).format('Do MMMM');
  }
}
