import { Component, Input } from '@angular/core';

/**
 * Tier colours, indexed so TIER_FILL[tier] lines up with TIER_NAMES in
 * models/badges.ts. Index 0 is unused.
 *
 * Per the badge-cards handoff (variant 2a, 2026-09-28): Gold #FDBD19, Silver
 * #D7D7E6, Bronze #F79824. All three were already tokens — the handoff's
 * values and the theme's are the same colours, so nothing new was introduced.
 *
 * Midnight Tide on each, which is both the icon and the pill text:
 *
 *     Bronze  #F79824   7.55
 *     Silver  #D7D7E6  11.76
 *     Gold    #FDBD19   9.94
 *
 * WORTH KNOWING: Gold and Bronze are 1.32:1 against EACH OTHER — both are
 * Golden Shore family, and they separate by hue rather than by lightness. A
 * deutan or protan viewer will not reliably tell one from the other, and in
 * greyscale they are the same swatch. Nothing rests on it, because the pill
 * under the disc says the tier in words; but colour alone does not carry the
 * tier here, whatever the palette is trying to do.
 */
const TIER_FILL = [
  '',
  'var(--ion-color-tertiary, #f79824)',
  'var(--rockpool-w4, #d7d7e6)',
  'var(--rockpool-gold-tint, #fdbd19)',
];

/** The unearned disc: a wash of the card's own blue, not a colour of its own. */
const MUTED_FILL = 'rgba(255, 255, 255, 0.12)';

/**
 * The badge mark: an icon on a tier-coloured disc, inside a progress ring.
 *
 * COLOUR SHOWS TIER, NOT CATEGORY, so all six badges read as one set — the
 * change the badge-cards handoff was written to make. An earlier version
 * coloured the disc per badge; that made a grid of six read as six unrelated
 * things, and left the tier to be carried by the pill alone.
 *
 * What still tells the badges apart is the icon, which is the app's own
 * Heroicons set (see GLYPHS in models/badges.ts) rather than the Lucide the
 * handoff suggests — kept on request, and the two sets are close enough in
 * construction that the geometry below is unchanged by it.
 *
 * Geometry is fixed in a 72-unit viewBox, so one set of numbers serves any
 * rendered size.
 */
@Component({
  selector: 'app-badge-mark',
  templateUrl: './badge-mark.component.html',
  styleUrls: ['./badge-mark.component.scss'],
  standalone: false,
})
export class BadgeMarkComponent {
  /** SVG path data on a 24-unit box. See GLYPHS in models/badges.ts. */
  @Input() glyph = '';

  /** 0 unearned, 1 bronze, 2 silver, 3 gold. Drives the whole palette. */
  @Input() tier = 0;

  /** 0-1 toward the next tier. */
  @Input() progress = 0;

  /** Rendered size in px. The geometry is a 72-unit viewBox, so it scales. */
  @Input() size = 72;

  /** Circumference of the ring (r = 33), for the dash array. */
  private static readonly C = 2 * Math.PI * 33;

  get earned(): boolean {
    return this.tier > 0;
  }

  get discFill(): string {
    return this.earned ? (TIER_FILL[this.tier] ?? TIER_FILL[1]) : MUTED_FILL;
  }

  /** The ring takes the disc's colour; there is none before the first tier. */
  get ringColour(): string {
    return this.discFill;
  }

  /** Midnight on a tier colour, the pale tint on the unearned wash. */
  get ink(): string {
    return this.earned ?
      'var(--ion-color-dark, #191d2d)' :
      'var(--rockpool-ocean-pale, #d1f4ff)';
  }

  /**
   * No arc at all until a tier is held.
   *
   * Straight from the handoff, and a deliberate choice rather than an
   * oversight in following it: the ring means "progress within a tier you
   * hold". The cost is real and was weighed — someone at 3 of 4 hubs sees the
   * same empty ring as someone at 0 of 4, and only the progress text tells
   * them apart. Hidden at zero progress too, where a round cap would render
   * as a stray dot.
   */
  get showProgress(): boolean {
    return this.earned && this.progress > 0;
  }

  get dashArray(): string {
    const c = BadgeMarkComponent.C;
    return `${Math.min(1, this.progress) * c} ${c}`;
  }
}
