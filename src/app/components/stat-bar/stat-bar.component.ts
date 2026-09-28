import { Component, Input } from '@angular/core';

/**
 * Which glyph a figure carries.
 *
 * Named for the MEASUREMENT, not the picture, so a change of icon is a change
 * in this file and nowhere else.
 */
export type StatIcon = 'records' | 'species' | 'points' | 'people' | 'events' | 'hubs';

/**
 * Heroicons v2, outline, 24px grid — the icon set the brand guidelines name
 * ("To ensure clarity and legibility, we use Heroicons (outlined) as the
 * primary icon set for The Rock Pool Project app", Shapes & Icons, p29).
 * MIT licensed, github.com/tailwindlabs/heroicons.
 *
 * Vendored as paths rather than approximated by hand: the guideline names a
 * specific set, so a look-alike would satisfy the letter of it and not the
 * point.
 */
const GLYPHS: Record<StatIcon, string> = {
  // document-text
  records: 'M19.5 14.25v-2.625a3.375 3.375 0 0 0-3.375-3.375h-1.5A1.125 1.125 0 0 1 ' +
    '13.5 7.125v-1.5a3.375 3.375 0 0 0-3.375-3.375H8.25m0 12.75h7.5m-7.5 3H12M10.5 ' +
    '2.25H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 ' +
    '1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 0 0-9-9Z',
  // magnifying-glass
  species: 'm21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z',
  // star
  points: 'M11.48 3.499a.562.562 0 0 1 1.04 0l2.125 5.111a.563.563 0 0 0 .475.345l5.518.442c' +
    '.499.04.701.663.321.988l-4.204 3.602a.563.563 0 0 0-.182.557l1.285 5.385a.562.562 0 0 ' +
    '1-.84.61l-4.725-2.885a.562.562 0 0 0-.586 0L6.982 20.54a.562.562 0 0 1-.84-.61l1.285-5' +
    '.386a.562.562 0 0 0-.182-.557l-4.204-3.602a.562.562 0 0 1 .321-.988l5.518-.442a.563.563 ' +
    '0 0 0 .475-.345L11.48 3.5Z',
  // users
  people: 'M15 19.128a9.38 9.38 0 0 0 2.625.372 9.337 9.337 0 0 0 4.121-.952 4.125 4.125 0 0 ' +
    '0-7.533-2.493M15 19.128v-.003c0-1.113-.285-2.16-.786-3.07M15 19.128v.106A12.318 12.318 0 ' +
    '0 1 8.624 21c-2.331 0-4.512-.645-6.374-1.766l-.001-.109a6.375 6.375 0 0 1 ' +
    '11.964-3.07M12 6.375a3.375 3.375 0 1 1-6.75 0 3.375 3.375 0 0 1 6.75 0Zm8.25 2.25a2.625 ' +
    '2.625 0 1 1-5.25 0 2.625 2.625 0 0 1 5.25 0Z',
  // map-pin, with its inner dot as a second subpath
  hubs: 'M15 10.5a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z M19.5 10.5c0 7.142-7.5 11.25-7.5 ' +
    '11.25S4.5 17.642 4.5 10.5a7.5 7.5 0 1 1 15 0Z',
  // calendar
  events: 'M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 0 1 2.25-2.25h13.5A2.25 2.25 0 0 ' +
    '1 21 7.5v11.25m-18 0A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75m-18 ' +
    '0v-7.5A2.25 2.25 0 0 1 5.25 9h13.5A2.25 2.25 0 0 1 21 11.25v7.5',
};

/** arrow-up-right — "this opens somewhere else". */
export const ARROW_GLYPH = 'm4.5 19.5 15-15m0 0H8.25m11.25 0v11.25';

/**
 * One figure in the row.
 *
 * `href` is what makes a figure a doorway rather than a claim: where it is
 * present the number links to the iNaturalist list it counts, and carries an
 * arrow saying so. Where it is absent — rarity points and events, which iNat
 * has no view for, or any figure we could not fetch — the number is plain
 * text. A figure is never linked to a list it might disagree with.
 */
export interface StatItem {
  icon: StatIcon;
  value: number;
  /** Plural noun, lowercase: "records", "species". */
  label: string;
  href?: string;
}

/**
 * The at-a-glance row: five figures across the top of a hub or a profile.
 *
 * One ground: a light one. The row carried a `blue` variant while the hub
 * page had a Tidal Blue panel; that panel went when the two screens were
 * matched up, and the variant went with it rather than sitting here unused.
 *
 * Built for story 7.3 and reused by 8.2.
 */
@Component({
  selector: 'app-stat-bar',
  templateUrl: './stat-bar.component.html',
  styleUrls: ['./stat-bar.component.scss'],
  standalone: false,
})
export class StatBarComponent {
  @Input() public stats: StatItem[] = [];

  public readonly arrow = ARROW_GLYPH;

  glyph(icon: StatIcon): string {
    return GLYPHS[icon];
  }

  trackByLabel(_index: number, stat: StatItem): string {
    return stat.label;
  }
}
