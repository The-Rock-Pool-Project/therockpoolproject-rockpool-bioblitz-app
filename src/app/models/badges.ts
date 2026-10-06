/**
 * Achievement badges — definitions and the tier arithmetic.
 *
 * Thresholds come from the client's "BRPC Badge levels" (Ben Holt,
 * 2026-10-05, rpubs.com/hamletben/brpcbadges), which supersedes the figures
 * in `planning/story 8.1.md`. They are duplicated in `functions/src/badges.ts`,
 * which awards the tiers; if you change one, change both.
 *
 * They are DELIBERATELY ASPIRATIONAL: derived from the full Big Rock Pool
 * Challenge dataset, while the app only stores records by people in an app
 * team. Crab Hunter gold sits above anything one person has ever recorded.
 * Client decision 2026-10-06, not an oversight to be corrected.
 *
 * Design: ~/Downloads/design_handoff_achievements (Claude Design, 2026-09-14).
 */

export type BadgeKey = 'points' | 'species' | 'events' | 'hubs' | 'crabs' | 'rare';

/** Index 0 is unused so `TIER_NAMES[tier]` reads directly. */
export const TIER_NAMES = ['', 'Bronze', 'Silver', 'Gold'] as const;

/** How many tiers each badge has. Used for the "of N tiers earned" summary. */
export const TIERS_PER_BADGE = 3;

/**
 * Glyph paths, drawn on Heroicons' 24-unit box with its origin at the top
 * left. The mark component centres the box in its 76-unit viewBox.
 *
 * Heroicons v2.2.0, outline — the icon set the brand guidelines name ("we use
 * Heroicons (outlined) as the primary icon set", Shapes & Icons, p29). MIT
 * licensed, github.com/tailwindlabs/heroicons. Vendored verbatim from the
 * published SVGs rather than approximated, and identical to the paths in
 * components/stat-bar, so a badge and the figure it counts carry the same
 * picture.
 *
 * Drawn as strokes at width 1.5 — Heroicons' own weight, not the stat row's
 * 1.6, which is a deliberate thickening for an 18px chip. Here the icon
 * renders around 34px, where the published weight is the one that looks right.
 */
export const GLYPHS: Record<string, string> = {
  // Rock Pooler — document-text. Kept from when this badge counted records;
  // it now counts rarity points, so the picture is a loose fit and worth
  // revisiting. Not changed here because the at-a-glance rarity chip beside
  // it is already a star, and Rare Find owns the sparkles.
  bucket: 'M19.5 14.25v-2.625a3.375 3.375 0 0 0-3.375-3.375h-1.5A1.125 1.125 0 0 1 ' +
    '13.5 7.125v-1.5a3.375 3.375 0 0 0-3.375-3.375H8.25m0 12.75h7.5m-7.5 3H12M10.5 ' +
    '2.25H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 ' +
    '1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 0 0-9-9Z',
  // Naturalist — magnifying-glass. Was a hand lens; same idea, published set.
  lens: 'm21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z',
  // Regular — calendar.
  cal: 'M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 0 1 2.25-2.25h13.5A2.25 2.25 0 0 ' +
    '1 21 7.5v11.25m-18 0A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75m-18 ' +
    '0v-7.5A2.25 2.25 0 0 1 5.25 9h13.5A2.25 2.25 0 0 1 21 11.25v7.5',
  // Wanderer — map-pin, with its inner dot as a second subpath.
  pin: 'M15 10.5a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z M19.5 10.5c0 7.142-7.5 11.25-7.5 ' +
    '11.25S4.5 17.642 4.5 10.5a7.5 7.5 0 1 1 15 0Z',
  /**
   * Crab Hunter — domed shell, two eye stalks, two raised claws, two legs.
   *
   * THE ONE GLYPH STILL DRAWN BY HAND. Heroicons has no crab and the brand
   * pack we hold contains no vectors at all, so the original is with Elixel;
   * if it arrives, this is the one to swap.
   *
   * Chosen from four candidates rendered side by side at 140 / 72 / 28px. A
   * rounder body read as a skull, and anything with four legs plus pincer
   * prongs turned to mush below 72px. Fewer, bolder parts won.
   *
   * Re-expressed on the 24-unit box when the others moved to Heroicons, so it
   * needs no special-casing in the mark: the drawing spans x 2..22 and y
   * 6.46..17.54, which is the same band the published icons occupy. Generated
   * from the original -13..13 path rather than retyped — scaled by 20/28 and
   * centred — so the shape that was picked is the shape that shipped.
   */
  crab: 'M6.286 13.964 A5.714 5.714 0 0 1 17.714 13.964 Z ' +
    'M9.857 8.964 V6.464 M14.143 8.964 V6.464 ' +
    'M6.286 11.107 L3.429 8.964 L2 10.393 M3.429 8.964 L3.071 6.464 ' +
    'M17.714 11.107 L20.571 8.964 L22 10.393 M20.571 8.964 L20.929 6.464 ' +
    'M8.429 13.964 L7 17.536 M15.571 13.964 L17 17.536',
  /**
   * Rare Find — sparkles.
   *
   * NOT `star`, which is what this was: the at-a-glance row's rarity-points
   * chip is a star, and both sit on this screen a few pixels apart.
   */
  star: 'M9.813 15.904 9 18.75l-.813-2.846a4.5 4.5 0 0 0-3.09-3.09L2.25 12l2.846-.813a4.5 ' +
    '4.5 0 0 0 3.09-3.09L9 5.25l.813 2.846a4.5 4.5 0 0 0 3.09 3.09L15.75 12l-2.846.813a4.5 ' +
    '4.5 0 0 0-3.09 3.09ZM18.259 8.715 18 9.75l-.259-1.035a3.375 3.375 0 0 ' +
    '0-2.455-2.456L14.25 6l1.036-.259a3.375 3.375 0 0 0 2.455-2.456L18 2.25l.259 1.035a3.375 ' +
    '3.375 0 0 0 2.456 2.456L21.75 6l-1.035.259a3.375 3.375 0 0 0-2.456 2.456ZM16.894 ' +
    '20.567 16.5 21.75l-.394-1.183a2.25 2.25 0 0 0-1.423-1.423L13.5 18.75l1.183-.394a2.25 ' +
    '2.25 0 0 0 1.423-1.423l.394-1.183.394 1.183a2.25 2.25 0 0 0 1.423 1.423l1.183.394-1.183' +
    '.394a2.25 2.25 0 0 0-1.423 1.423Z',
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
  /** Imperative used in the Next-up copy: "Earn 100 points to reach Bronze." */
  verb: string;
  /** Bronze, silver, gold. Ascending. */
  thresholds: [number, number, number];
  glyph: string;
}

export const BADGES: BadgeDefinition[] = [
  {
    // No longer a count of records: Ben's doc redefines Rock Pooler as the
    // SUM of rarity points across research-grade records. The same figure
    // appears in the at-a-glance row above, which the client accepted.
    key: 'points', name: 'Rock Pooler', recognises: 'rarity points earned',
    unit: 'points', one: 'point', verb: 'Earn',
    thresholds: [100, 1000, 10000], glyph: GLYPHS['bucket'],
  },
  {
    key: 'species', name: 'Naturalist', recognises: 'different species found',
    unit: 'species', one: 'species', verb: 'Find',
    thresholds: [25, 100, 250], glyph: GLYPHS['lens'],
  },
  {
    key: 'events', name: 'Regular', recognises: 'events attended',
    unit: 'events', one: 'event', verb: 'Attend',
    thresholds: [2, 5, 10], glyph: GLYPHS['cal'],
  },
  {
    key: 'hubs', name: 'Wanderer', recognises: 'different hubs visited',
    unit: 'hubs', one: 'hub', verb: 'Visit',
    thresholds: [2, 3, 5], glyph: GLYPHS['pin'],
  },
  {
    key: 'crabs', name: 'Crab Hunter', recognises: 'different crab species',
    unit: 'crab species', one: 'crab species', verb: 'Find',
    thresholds: [5, 10, 20], glyph: GLYPHS['crab'],
  },
  {
    key: 'rare', name: 'Rare Find', recognises: 'uncommon species found',
    unit: 'uncommon species', one: 'uncommon species', verb: 'Find',
    thresholds: [1, 5, 10], glyph: GLYPHS['star'],
  },
];

/**
 * NOTE on falling figures. Four of the six badges count research-grade
 * records only, and research grade can be LOST when an identification is
 * disputed, so a number under a badge can go down. Client decision
 * 2026-10-06: show the live figure rather than freeze a high-water mark, and
 * say so on screen. That copy lives in `MePage.footnote`, beside the other
 * two states it has to share a line with, rather than as a constant here.
 */

/** The raw per-participant measurements the badges are computed from. */
export type BadgeValues = Record<BadgeKey, number>;

/**
 * The `userBadgeState/{uid}` document, as the client reads it.
 *
 * A deliberate TWIN of `BadgeState` in functions/src/badges.ts. The two
 * projects cannot import from each other, so the shape and the arithmetic
 * below are duplicated on purpose; change one, change both. The alternative
 * was the client hand-rolling the same sums inside its service, which is how
 * this drifted before.
 */
export interface StoredBadgeState {
  /** All records per event, any grade. Feeds Regular. */
  recordsByEvent?: Record<string, number>;
  /** Research-grade rarity points per event. Feeds Rock Pooler. */
  pointsByEvent?: Record<string, number>;
  /** Research-grade taxa, id -> iNat ancestry. Feeds Naturalist. */
  speciesTaxa?: Record<string, string>;
  crabSpecies?: number[];
  rareSpecies?: number[];
  hubs?: string[];
  /** Pre-2026-10-06 shape: bare taxon ids, no ancestry. Read-only. */
  species?: number[];
}

/**
 * Count the taxa that are leaves of the recorded set.
 *
 * Ben's rule: recording both Carcinus and Carcinus maenas is one taxon, not
 * two, because the ancestor is superseded by the descendant.
 *
 * iNat's `ancestry` lists a taxon's ancestors and does not include the taxon
 * itself. The `part !== id` guard is there in case that changes: a taxon in
 * its own ancestry would prune itself, and every participant's species count
 * would read zero, which looks like an empty database rather than a bug.
 *
 * @param taxa taxon id to its slash-separated ancestry
 * @return how many have no recorded descendant superseding them
 */
export function pruneToLeaves(taxa: Record<string, string>): number {
  const ids = Object.keys(taxa);
  if (ids.length < 2) return ids.length;

  const ancestors = new Set<string>();
  for (const id of ids) {
    const ancestry = taxa[id];
    if (!ancestry) continue;
    for (const part of ancestry.split('/')) {
      if (part && part !== id) ancestors.add(part);
    }
  }
  return ids.filter((id) => !ancestors.has(id)).length;
}

/**
 * Reduce a stored state document to the six measurements.
 *
 * @param state the `userBadgeState/{uid}` document, or an empty object
 * @return the measurements, every key present and zero by default
 */
export function valuesFromBadgeState(state: StoredBadgeState): BadgeValues {
  const counts = Object.keys(state.recordsByEvent ?? {})
    .map((k) => (state.recordsByEvent as Record<string, number>)[k]);
  const points = Object.keys(state.pointsByEvent ?? {})
    .map((k) => (state.pointsByEvent as Record<string, number>)[k]);

  return {
    points: points.reduce((n, v) => n + (v ?? 0), 0),
    // From recordsByEvent, never pointsByEvent: attendance is all-grades, so
    // an event where nothing was verified still counts as one attended.
    events: counts.filter((v) => v > 0).length,
    // A max, not a preference. During the window between deploying and
    // running a full rebuild, a participant has a complete legacy `species`
    // list AND a `speciesTaxa` holding only the events synced since. Taking
    // the new field there would collapse their count while the earned tier
    // stayed on screen. A rebuild replaces the document and drops `species`,
    // after which only the pruned figure remains. See the twin in
    // functions/src/badges.ts.
    species: Math.max(
      state.speciesTaxa ? pruneToLeaves(state.speciesTaxa) : 0,
      state.species?.length ?? 0,
    ),
    crabs: state.crabSpecies?.length ?? 0,
    rare: state.rareSpecies?.length ?? 0,
    hubs: state.hubs?.length ?? 0,
  };
}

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
  /** "12 of 25 species", or "1,240 points" at gold. Thousands are grouped. */
  progressText: string;
  /**
   * The tier currently HELD — "Bronze", "Silver", "Gold" — or empty when
   * none is. Deliberately what you have, not what comes next: a card full of
   * "Bronze next" reads as a list of things you have failed to do, which is
   * the opposite of what the screen is for.
   */
  tierText: string;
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
  // Rock Pooler's gold is 10,000, which is unreadable unspaced. Grouping is
  // applied to every badge so one card cannot format differently from the
  // rest; below 1,000 it changes nothing.
  const fmt = (n: number) => n.toLocaleString('en-GB');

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
      progressText: gold ?
        `${fmt(value)} ${b.unit}` :
        `${fmt(value)} of ${fmt(next as number)} ${b.unit}`,
      tierText: tier === 0 ? '' : TIER_NAMES[tier],
    };
  });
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
