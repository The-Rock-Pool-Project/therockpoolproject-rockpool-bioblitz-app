import { Component, Input, OnInit } from '@angular/core';
import moment from 'moment';
import { WebflowEvent } from 'src/app/models/event';

@Component({
  selector: 'app-event-item',
  templateUrl: './event-item.component.html',
  styleUrls: ['./event-item.component.scss'],
})
export class EventItemComponent  implements OnInit {

  @Input() public event!: WebflowEvent;

  constructor() { }

  ngOnInit() {}

  public formatDate() {
    return moment(this.event.fieldData['date---helps-us-only-shows-upcoming-events-we-cant-do-this-using-the-date-and-time-field']).format('Do MMMM');
  }
}
