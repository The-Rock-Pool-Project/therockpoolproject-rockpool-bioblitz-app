import { Component, Input } from '@angular/core';

/**
 * Tier colours, indexed so TIER_FILL[tier] lines up with TIER_NAMES in
 * models/badges.ts. Index 0 is unused.
 *
 * Silver and Gold are the client's medal values (2026-10-06); Bronze stayed
 * Golden Shore at their request the same day. Defined once in
 * theme/variables.scss, where the measurements and the trade-off live,
 * because the tier pill in me.page.scss has to match these exactly.
 *
 * Midnight Tide on each, which is both the icon and the pill text:
 *
 *     Bronze  #F79824   7.55
 *     Silver  #BEBEBE   9.00
 *     Gold    #FFD700  11.93
 *
 * Bronze and Silver are 1.19:1 against EACH OTHER, so colour alone does not
 * separate them in greyscale or for a deutan/protan viewer. Nothing rests on
 * it, because the pill under the disc says the tier in words — but it is the
 * reason that pill is not decorative and should not be removed.
 */
const TIER_FILL = [
  '',
  'var(--rockpool-tier-bronze, #f79824)',
  'var(--rockpool-tier-silver, #bebebe)',
  'var(--rockpool-tier-gold, #ffd700)',
];

/** The unearned disc: a wash of the card's own blue, not a colour of its own. */
const MUTED_FILL = 'rgba(255, 255, 255, 0.12)';

/**
 * How far the 24-unit glyph box is scaled inside the 72-unit mark.
 *
 * 1.4, raised from the handoff's 1.0833 on 2026-10-06 at the client's
 * request. The glyphs fill 20 of their 24 units, so this puts the ink at
 * 1.4 * 20 = 28 units across a 56-unit disc: HALF THE DIAMETER. The handoff's
 * value gave 39%, which left the discs looking empty.
 *
 * The client asked about 95%. That needs a scale of 2.66, where the glyph
 * box (63.8) is wider than the disc it sits on and the crab's claws cross
 * into the progress ring. Rendered at 39, 46, 54, 61, 71 and 95% before
 * settling here.
 *
 * NOTE THE STROKE SCALES TOO. `stroke-width` is declared inside this
 * transform, so the 1.8 becomes 2.52 on the 72-unit box. That is a feature
 * for the crab, whose lines were too thin, and the reason not to go much
 * past 1.4 for the rest: at 1.7 the calendar and the map pin turn heavy.
 */
const GLYPH_SCALE = 1.4;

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

  /**
   * Paint the glyph as a FILL rather than the usual 1.8-unit stroke.
   *
   * Only the crab sets it. Its artwork's shapes are its lines, so stroking
   * would draw an outline around each line instead of the line itself.
   */
  @Input() filled = false;

  /**
   * Per-glyph size multiplier on top of GLYPH_SCALE. 1 leaves it alone.
   *
   * Only the crab raises it, to 1.21. Its ink is narrower than the others
   * (17.3 of its 24-unit box against roughly 19 to 20) and its lines are
   * thinner, so at the shared scale it reads smaller than its siblings even
   * though its box is the same size.
   */
  @Input() glyphScale = 1;

  /**
   * Thicken a FILLED glyph by stroking it in the same ink. 0 leaves it alone.
   *
   * Only the crab uses it. Its artwork's lines are about 0.68 glyph units
   * where every other glyph is stroked at 1.8, so even allowing for its
   * larger scale it renders at roughly half their weight.
   *
   * Has a ceiling, because a stroke grows a filled shape on EVERY side and
   * the crab's legs are close together: two shapes a gap g apart meet once
   * the bulk reaches g. Measured by eye at the shipped scale, the leg
   * cluster starts closing around 0.5 and is a blob by 0.65.
   */
  @Input() bulk = 0;

  /**
   * Optional FILLED path drawn over the glyph, on the same 24-unit box.
   *
   * Exists for the starfish's body dots. Everything else here is an outline
   * stroked at 1.8, and the dots are smaller across than that, so stroking
   * them would merge them into a single blob inside the starfish.
   */
  @Input() detail = '';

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
   * Centre the glyph's own 24-unit box in the 72-unit mark, at size.
   *
   * The two translates are what centre it: a glyph path is drawn from (0,0)
   * of its own box, so without the -12 it would hang down and right of the
   * disc. Built here rather than in the template so the scale is one number
   * in one place.
   *
   * @return an SVG transform for the glyph group
   */
  get glyphTransform(): string {
    const s = GLYPH_SCALE * (this.glyphScale || 1);
    return `translate(36 36) scale(${s}) translate(-12 -12)`;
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
