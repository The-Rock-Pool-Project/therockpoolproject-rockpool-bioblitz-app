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

  /**
   * A size class keyed to how many characters the score actually renders as.
   *
   * The disc is a fixed 42px, so a four-figure score sets wider than the
   * circle it sits in and spills out of both sides — first seen on a verified
   * team score of 1316. Stepping the type down keeps the number inside the
   * shape rather than growing the shape, because the circle is the motif the
   * whole app is built on.
   *
   * Measured from the rendered string, not from digits, so a future decimal
   * or minus sign is counted rather than silently overflowing.
   */
  public get sizeClass(): string {
    const length = `${this.score ?? 0}`.length;
    return length <= 2 ? '' : `d${Math.min(length, 6)}`;
  }
}
