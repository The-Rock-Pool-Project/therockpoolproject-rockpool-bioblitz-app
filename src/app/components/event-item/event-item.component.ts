import { Component, Input } from '@angular/core';
import { format } from 'date-fns';
import { AppEvent } from 'src/app/models/event-domain';

@Component({
    selector: 'app-event-item',
    templateUrl: './event-item.component.html',
    styleUrls: ['./event-item.component.scss'],
    standalone: false
})
export class EventItemComponent {

  @Input() public event!: AppEvent;

  public formatDate() {
    return format(new Date(this.event.startsAt), 'do MMMM');
  }
}
