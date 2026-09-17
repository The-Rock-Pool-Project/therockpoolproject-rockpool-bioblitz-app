/**
 * Achievement badges — definitions and the tier arithmetic.
 *
 * Thresholds are locked in `planning/story 8.1.md` and calibrated against the
 * live project rather than chosen by feel. They are duplicated in
 * `functions/src/badges.ts`, which awards the tiers; if you change one, change
 * both, and re-run `scripts/calibrate-badges.mjs` to check the ladder still
 * has every tier reachable by a real person.
 *
 * Design: ~/Downloads/design_handoff_achievements (Claude Design, 2026-09-14).
 */

export type BadgeKey = 'records' | 'species' | 'events' | 'hubs' | 'crabs' | 'rare';

/** Index 0 is unused so `TIER_NAMES[tier]` reads directly. */
export const TIER_NAMES = ['', 'Bronze', 'Silver', 'Gold'] as const;

/** How many tiers each badge has. Used for the "of N tiers earned" summary. */
export const TIERS_PER_BADGE = 3;

/**
 * Glyph paths, drawn in a box centred on (0, 0) spanning roughly -13..13.
 * The mark component translates them to the centre of its 76-unit viewBox.
 *
 * All are single stroke paths (stroke-width 3.2, round caps and joins, no
 * fill) so they carry the same visual weight and stay legible at 28px.
 */
export const GLYPHS: Record<string, string> = {
  // Rock Pooler — a rock pooling bucket.
  bucket: 'M-10 -7 L-7 11 L7 11 L10 -7 Z M-10 -7 H10 M-6 -7 A6 6 0 0 1 6 -7',
  // Naturalist — a hand lens.
  lens: 'M-11 -3 A8 8 0 1 0 5 -3 A8 8 0 1 0 -11 -3 M2.7 2.7 L11 11',
  // Regular — a calendar with a tick.
  cal: 'M-11 -8 H11 V11 H-11 Z M-11 -2 H11 M-6 -12 V-5 M6 -12 V-5 M-4 5 L-1 8 L5 2',
  // Wanderer — a map pin.
  pin: 'M0 12 C-7 4 -10 0 -10 -4 A10 10 0 0 1 10 -4 C10 0 7 4 0 12 Z M0 -4 m-3 0 a3 3 0 1 0 6 0 a3 3 0 1 0 -6 0',
  /**
   * Crab Hunter — domed shell, two eye stalks, two raised claws, two legs.
   *
   * Redrawn rather than taken from the handoff. The supplied glyph was a
   * 9,178-character auto-trace of the brand's raster crab: 30x the size of
   * every other glyph here, a filled path rather than a stroke, and — as the
   * designer noted — visibly thinner than its siblings at 28px. The brand pack
   * we hold contains no vectors at all, so the original is with Elixel; if it
   * arrives, this is the one glyph worth swapping.
   *
   * Chosen from four candidates rendered side by side at 140 / 72 / 28px. A
   * rounder body read as a skull, and anything with four legs plus pincer
   * prongs turned to mush below 72px. Fewer, bolder parts won.
   */
  crab: 'M-8 4 A8 8 0 0 1 8 4 Z M-3 -3 V-6.5 M3 -3 V-6.5 ' +
    'M-8 0 L-12 -3 L-14 -1 M-12 -3 L-12.5 -6.5 ' +
    'M8 0 L12 -3 L14 -1 M12 -3 L12.5 -6.5 ' +
    'M-5 4 L-7 9 M5 4 L7 9',
  // Rare Find — a star.
  star: 'M0 -13 L3.23 -4.45 L12.36 -4.02 L5.23 1.7 L7.64 10.52 L0 5.5 ' +
    'L-7.64 10.52 L-5.23 1.7 L-12.36 -4.02 L-3.23 -4.45 Z',
};

export interface BadgeDefinition {
  key: BadgeKey;
  name: string;
  /** Plain-English description, shown on the reference sheet. */
  recognises: string;
  /** Plural unit, e.g. "species". */
  unit: string;
  /** Singular unit, for "1 more record and it's yours". */
  one: string;
  /** Imperative used in the Next-up copy: "Make 10 records to earn Bronze." */
  verb: string;
  /** Bronze, silver, gold. Ascending. */
  thresholds: [number, number, number];
  glyph: string;
}

export const BADGES: BadgeDefinition[] = [
  {
    key: 'records', name: 'Rock Pooler', recognises: 'records made',
    unit: 'records', one: 'record', verb: 'Make',
    thresholds: [10, 50, 200], glyph: GLYPHS['bucket'],
  },
  {
    key: 'species', name: 'Naturalist', recognises: 'different species found',
    unit: 'species', one: 'species', verb: 'Find',
    thresholds: [20, 60, 150], glyph: GLYPHS['lens'],
  },
  {
    key: 'events', name: 'Regular', recognises: 'events attended',
    unit: 'events', one: 'event', verb: 'Attend',
    thresholds: [3, 8, 20], glyph: GLYPHS['cal'],
  },
  {
    key: 'hubs', name: 'Wanderer', recognises: 'different hubs visited',
    unit: 'hubs', one: 'hub', verb: 'Visit',
    thresholds: [2, 4, 6], glyph: GLYPHS['pin'],
  },
  {
    key: 'crabs', name: 'Crab Hunter', recognises: 'different crab species',
    unit: 'crab species', one: 'crab species', verb: 'Find',
    thresholds: [3, 5, 7], glyph: GLYPHS['crab'],
  },
  {
    key: 'rare', name: 'Rare Find', recognises: 'uncommon species found',
    unit: 'uncommon species', one: 'uncommon species', verb: 'Find',
    thresholds: [1, 3, 6], glyph: GLYPHS['star'],
  },
];

/** The raw per-participant measurements the badges are computed from. */
export type BadgeValues = Record<BadgeKey, number>;

/**
 * What the `rebuildUserBadges` callable reports back.
 *
 * Mirrors the return of `rebuildAllUserBadges` in functions/src/badges.ts.
 * `tierSpread` and `sample` exist for the dry run: awards are never revoked,
 * so the spread is the only chance to see that a threshold is wrong before
 * it is permanent.
 */
export interface RebuildUserBadgesResult {
  dryRun: boolean;
  participants: number;
  observations: number;
  /** Participants whose awards changed. Always 0 on a dry run. */
  awarded: number;
  tierSpread: Record<string, { bronze: number; silver: number; gold: number }>;
  sample: Array<{ userId: string } & BadgeValues>;
}

/** One badge, resolved against a participant's values. */
export interface BadgeProgress extends BadgeDefinition {
  value: number;
  /** 0 = unearned, 1 = bronze, 2 = silver, 3 = gold. */
  tier: number;
  gold: boolean;
  /** The next threshold, or undefined at gold. */
  next?: number;
  /** 0-1. Always 1 at gold. */
  prog: number;
  remaining: number;
  /** "Bronze" / "Silver" / "Gold" — the tier being worked toward. */
  nextTier: string;
  /** "12 of 20 species", or "214 records" at gold. */
  progressText: string;
  /**
   * The tier currently HELD — "Bronze", "Silver", "Gold" — or empty when
   * none is. Deliberately what you have, not what comes next: a card full of
   * "Bronze next" reads as a list of things you have failed to do, which is
   * the opposite of what the screen is for.
   */
  tierText: string;
  /** Three pip states, filled up to the current tier. */
  pips: ('off' | 'on' | 'gold')[];
}

/**
 * Resolve every badge against a participant's values.
 *
 * Mirrors `derive()` in the design pack exactly, so the screen and the
 * reference board cannot drift apart. Pure — all the tier arithmetic lives
 * here rather than in the template, which is what makes the boundaries
 * (zero, exactly on a threshold, gold) testable.
 *
 * @param values raw measurements; a missing key counts as zero
 * @return one entry per badge, in definition order
 */
export function deriveBadges(values: Partial<BadgeValues>): BadgeProgress[] {
  return BADGES.map((b) => {
    const value = values[b.key] ?? 0;
    const tier = b.thresholds.filter((t) => value >= t).length;
    const gold = tier === TIERS_PER_BADGE;
    // Undefined at gold — nothing below may divide by it.
    const next = gold ? undefined : b.thresholds[tier];

    return {
      ...b,
      value,
      tier,
      gold,
      next,
      prog: gold ? 1 : value / (next as number),
      remaining: gold ? 0 : (next as number) - value,
      nextTier: gold ? 'Gold' : TIER_NAMES[tier + 1],
      progressText: gold ? `${value} ${b.unit}` : `${value} of ${next} ${b.unit}`,
      tierText: tier === 0 ? '' : TIER_NAMES[tier],
      pips: [1, 2, 3].map((t) =>
        t > tier ? 'off' : t === TIERS_PER_BADGE ? 'gold' : 'on'),
    };
  });
}

/** The "Next up" card's subject, plus its ready-made copy. */
export interface NextUp extends BadgeProgress {
  line: string;
  /** Bar width, floored so a zero-progress bar still shows a sliver. */
  pct: string;
}

/**
 * Pick the badge to feature: closest to its next tier, tie-broken by fewest
 * remaining. Returns null once everything is gold, when the card is hidden.
 *
 * @param list output of deriveBadges
 * @return the featured badge, or null
 */
export function pickNextUp(list: BadgeProgress[]): NextUp | null {
  const candidates = list.filter((b) => !b.gold);
  if (!candidates.length) return null;

  const [top] = [...candidates].sort(
    (a, b) => (b.prog - a.prog) || (a.remaining - b.remaining));

  const unit = top.remaining === 1 ? top.one : top.unit;
  const line = top.value === 0 ?
    `${top.verb} ${top.next === 1 ? 'your first' : top.next} ${unit} to earn ${top.nextTier}.` :
    `${top.remaining} more ${unit} and it's yours. ${top.value} of ${top.next} so far.`;

  return { ...top, line, pct: `${Math.max(4, Math.round(top.prog * 100))}%` };
}

/** Headline figures for the summary strip. */
export interface BadgeSummary {
  /** Tiers earned across all badges, 0..badges*3. */
  tiersEarned: number;
  /** Badges at bronze or above. */
  badgesStarted: number;
  goldCount: number;
  /** True when nothing at all has been earned yet. */
  isNewParticipant: boolean;
  totalTiers: number;
  badgeCount: number;
}

/**
 * Summarise a derived badge list.
 *
 * @param list output of deriveBadges
 * @return headline figures for the summary strip
 */
export function summariseBadges(list: BadgeProgress[]): BadgeSummary {
  const tiersEarned = list.reduce((n, b) => n + b.tier, 0);
  return {
    tiersEarned,
    badgesStarted: list.filter((b) => b.tier > 0).length,
    goldCount: list.filter((b) => b.gold).length,
    isNewParticipant: tiersEarned === 0,
    totalTiers: list.length * TIERS_PER_BADGE,
    badgeCount: list.length,
  };
}
