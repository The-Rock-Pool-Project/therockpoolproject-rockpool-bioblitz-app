/**
 * Generated decorative circles for a card.
 *
 * The brand's motif is scattered circles of varying size bleeding off edges —
 * it runs through the splash screen and the share card. Giving every card the
 * same fixed circle makes a grid or list look stamped from one template, which
 * is what this fixes.
 *
 * Used by the hub cards and the achievement badge cards. Extracted here when
 * the second consumer appeared rather than copied.
 */

/** One circle, ready to bind as inline styles. */
export interface DecorativeCircle {
  size: number;
  /** A `calc()` pinning the circle's BOTTOM edge inside the card's top band. */
  top: string;
  /** Percentage; the CSS applies a -50% translate so this is the centre. */
  left: string;
  opacity: number;
}

export interface CircleOptions {
  /** [min, max] px for the large anchor circle. */
  anchor: [number, number];
  /** [min, max] px for the smaller satellites. */
  satellite: [number, number];
  /**
   * How far down the card a circle's bottom edge may reach, as a percentage
   * of card height. Keeps the cluster clear of the content below it.
   */
  maxBottomPct?: number;
  /** Most circles on one card. */
  maxCount?: number;
  /**
   * Cap on a circle's opacity.
   *
   * For decoration behind TEXT this is a legibility control, not a taste
   * one: a circle is a second background, and the text must still pass
   * against the lighter colour it creates. Measured on the hub page's deep
   * blue panel — an Ocean Spark circle at 0.58 dropped the Ocean Spark tint
   * label from 6.19:1 to 3.41:1, under the 4.5:1 it needs; at 0.25 it holds
   * 4.75:1.
   */
  maxOpacity?: number;
}

/**
 * Hash a string to a 32-bit unsigned integer.
 *
 * @param {string} value input
 * @return {number} seed
 */
function hash(value: string): number {
  let h = 2166136261;
  for (let i = 0; i < value.length; i++) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Small deterministic PRNG (mulberry32).
 *
 * @param {number} seed starting state
 * @return {() => number} generator returning 0-1
 */
function seeded(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Build a card's circles, stable for a given seed.
 *
 * SEEDED, NEVER `Math.random()`. Lists re-render whenever their data reloads
 * or a filter changes, and a card that reshuffles its own decoration reads as
 * a rendering bug rather than as decoration.
 *
 * Three things make the result look composed rather than scattered:
 *
 *   - A varying COUNT (one to three) breaks up a grid far more than varying
 *     size alone.
 *   - The first circle is a large anchor and any others are small satellites.
 *     Sizing them all freely produced cards that were either all-large or
 *     all-small, and a three-circle card three times as heavy as its
 *     neighbour.
 *   - Position is `calc(<pct>% - <size>px)`, so the bottom edge is pinned to a
 *     fraction of the card. A fixed pixel offset drifts out of the intended
 *     band as soon as a card grows — and these cards do grow, when a name
 *     wraps to a second line.
 *
 * The caller must also ensure the circles paint BEHIND the content. See the
 * `> :not(.card__circle) { position: relative; z-index: 1; }` rule the card
 * stylesheets use, which mirrors `.header--circles` in global.scss: an
 * absolutely positioned circle otherwise outranks static content beside it.
 *
 * @param {string} seed stable id for the card — a hub id, a badge key
 * @param {CircleOptions} opts size ranges and bounds
 * @return {DecorativeCircle[]} circles to render, anchor first
 */
export function decorativeCircles(
  seed: string,
  opts: CircleOptions,
): DecorativeCircle[] {
  const { anchor, satellite, maxBottomPct = 25, maxCount = 3, maxOpacity = 1 } = opts;
  const rnd = seeded(hash(seed));
  const count = 1 + Math.floor(rnd() * maxCount);
  const circles: DecorativeCircle[] = [];

  for (let i = 0; i < count; i++) {
    const isAnchor = i === 0;
    const [lo, hi] = isAnchor ? anchor : satellite;
    const size = lo + Math.round(rnd() * (hi - lo));
    // Keep the band a little clear of its own ceiling so a cluster does not
    // sit flush against the boundary.
    const bottomPct = maxBottomPct * 0.44 + rnd() * (maxBottomPct * 0.56);

    // The anchor is pushed toward one edge so it BLEEDS off. Left free, a
    // large circle lands mid-card and reads as a pale dome sitting behind the
    // content — which looks like a mistake rather than a motif. Satellites are
    // small enough to go anywhere.
    // Tight to the edge: on a 370px card a 100px circle only clears the edge
    // if its centre is inside ~13%, so a wider bias band left four of ten
    // anchors sitting fully inside as domes.
    const left = isAnchor ?
      (rnd() < 0.5 ? -12 + rnd() * 22 : 90 + rnd() * 22) :
      -8 + rnd() * 116;

    circles.push({
      size,
      top: `calc(${bottomPct.toFixed(1)}% - ${size}px)`,
      left: `${Math.round(left)}%`,
      // Satellites carry a little more opacity so they register beside the
      // anchor rather than disappearing next to it.
      opacity: Math.min(
        maxOpacity,
        Math.round((i === 0 ? 0.36 + rnd() * 0.2 : 0.42 + rnd() * 0.22) * 100) / 100),
    });
  }

  return circles;
}
