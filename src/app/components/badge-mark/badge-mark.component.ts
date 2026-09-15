import { Component, Input } from '@angular/core';

/**
 * The badge mark: a glyph on a disc, ringed by a progress arc.
 *
 * Per the Claude Design handoff (2026-09-14). Tier reads as ring COUNT and
 * disc colour, never as a metal ramp — bronze is a plain blue disc, silver
 * adds an inner ring, gold moves to Golden Shore and closes the outer ring.
 * That is what makes it survive monochrome and a print-out, and it sidesteps
 * the fact that bronze/silver/gold are not brand colours.
 *
 * One component covers all three sizes (72px grid, 64px hero, 28px summary)
 * and all four states.
 */
@Component({
  selector: 'app-badge-mark',
  templateUrl: './badge-mark.component.html',
  styleUrls: ['./badge-mark.component.scss'],
  standalone: false,
})
export class BadgeMarkComponent {
  /** SVG path data, drawn centred on (0,0). See GLYPHS in models/badges.ts. */
  @Input() glyph = '';

  /** 0 unearned, 1 bronze, 2 silver, 3 gold. */
  @Input() tier = 0;

  /** 0-1. The arc is hidden at 0 so a round line-cap does not leave a dot. */
  @Input() progress = 0;

  /** Rendered size in px. The geometry is a 76-unit viewBox, so it scales. */
  @Input() size = 72;

  /**
   * Whether to draw the track and arc. Off where a 3-unit ring becomes a
   * smudge.
   */
  @Input() showArc = true;

  /**
   * Which ground the mark is drawn on.
   *
   * The whole palette inverts on blue: a Tidal Blue disc on a Tidal Blue card
   * is invisible, so an earned badge becomes a WHITE disc with a blue glyph.
   * Gold keeps Golden Shore, which reads on either ground.
   */
  @Input() ground: 'light' | 'blue' = 'light';

  /**
   * Which colour the progress arc takes.
   *
   * `tier` follows the disc — dark blue on a blue disc, dark orange on gold.
   * `gold` forces the orange regardless, for the Next-up card, where the
   * progress bar underneath is already gold and a blue arc read as a second,
   * unrelated indicator.
   */
  @Input() arcTone: 'tier' | 'gold' = 'tier';

  get onBlue(): boolean {
    return this.ground === 'blue';
  }

  /** Circumference of the arc circle (r = 34.5), for the dash array. */
  private static readonly C = 2 * Math.PI * 34.5;

  /** Disc radius with the ring drawn, and the radius that fills the box. */
  private static readonly DISC_R = 29;
  private static readonly FULL_R = 35;

  get isGold(): boolean {
    return this.tier === 3;
  }

  /** Silver and gold carry an inner ring; bronze and unearned do not. */
  get hasInnerRing(): boolean {
    return this.tier >= 2;
  }

  /** Golden Shore at gold; otherwise Tidal Blue on light, white on blue. */
  get discFill(): string {
    if (this.isGold) return 'var(--ion-color-tertiary, #f79824)';
    if (this.onBlue) {
      // A translucent white for unearned so the card's blue still reads
      // through it — the equivalent of the pale tint on a light ground.
      return this.tier > 0 ? '#ffffff' : 'rgba(255, 255, 255, 0.22)';
    }
    return this.tier > 0 ?
      'var(--ion-color-primary, #2176ff)' :
      'var(--rockpool-ocean-tint, #edfbff)';
  }

  /** Glyph and inner ring: whichever of blue/white the disc is not. */
  get ink(): string {
    if (this.isGold) return '#ffffff';
    if (this.onBlue) {
      return this.tier > 0 ? 'var(--ion-color-primary, #2176ff)' : '#ffffff';
    }
    return this.tier > 0 ? '#ffffff' : 'var(--ion-color-primary, #2176ff)';
  }

  /** The unfilled ring. A white wash on blue; the grey token on light. */
  get trackColour(): string {
    return this.onBlue ?
      'rgba(255, 255, 255, 0.32)' :
      'var(--badge-track, #c2c4d6)';
  }

  /**
   * The filled part of the ring: a darker version of whatever the disc is.
   *
   * Dark orange on the gold disc, dark blue on every other. A single orange
   * for all tiers was tried and looked wrong against the blue discs — the two
   * hues fight at this size.
   *
   * Both are SHADES, not the face colours. Golden Shore #F79824 is 2.22:1 on
   * the white it is drawn on and 1.28:1 against the grey track, so it would be
   * neither visible nor tellable apart from the unfilled part. Ionic's
   * --ion-color-primary-shade was too close to the disc's own blue to read as
   * a separate ring.
   */
  get arcColour(): string {
    // On blue the dark-blue arc would vanish, so progress switches to the
    // Golden Shore tint — the same colour the Next-up card's progress bar
    // already uses on this ground.
    if (this.onBlue) return 'var(--rockpool-gold-tint, #fdbd19)';
    // Golden Shore itself, chosen for brightness over the darker shade. Note
    // it measures 2.22:1 against the white well it is drawn on, below the 3:1
    // floor for a graphic that carries meaning — the grey track behind it is
    // what keeps the ring's shape readable.
    return this.isGold || this.arcTone === 'gold' ?
      'var(--ion-color-tertiary, #f79824)' :
      'var(--rockpool-blue-shade, #1753b3)';
  }

  /** Hidden at zero progress, where a round cap would render as a stray dot. */
  get showProgress(): boolean {
    return this.showArc && this.progress > 0;
  }

  /**
   * Grow the disc to fill the box when no arc is drawn.
   *
   * The geometry reserves the outer band for the track and arc. Simply hiding
   * them leaves that band empty, which on the Next-up card turned the white
   * well into a thick halo round a small disc. Scaling the whole group keeps
   * the disc, inner ring and glyph in proportion to each other.
   */
  get contentTransform(): string {
    if (this.showArc) return '';
    const k = BadgeMarkComponent.FULL_R / BadgeMarkComponent.DISC_R;
    return `translate(38 38) scale(${k.toFixed(4)}) translate(-38 -38)`;
  }

  get dashArray(): string {
    const c = BadgeMarkComponent.C;
    return `${Math.min(1, this.progress) * c} ${c}`;
  }

  /**
   * Glyphs shrink inside the inner ring at silver and gold so they do not
   * collide with it.
   */
  get glyphTransform(): string {
    return this.hasInnerRing ? 'translate(38 38) scale(0.8)' : 'translate(38 38)';
  }
}
