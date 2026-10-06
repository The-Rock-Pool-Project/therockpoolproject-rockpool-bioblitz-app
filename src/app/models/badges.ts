import { CRAB_GLYPH } from './glyph-crab';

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
  /**
   * Rock Pooler — THE BRAND STARFISH, not a Heroicon.
   *
   * The one deliberate departure from the Heroicons rule, at the client's
   * request (2026-10-06): this is the starfish from the app icon, so the
   * badge for overall contribution carries the project's own mark.
   *
   * Taken from the vector in assets/logo-color.svg rather than traced from
   * assets/icons/icon-512.png, so it is the real artwork. The logo draws it
   * as a white knockout inside a rounded tile; this is that silhouette's
   * outline alone, with the tile and the four body dots dropped, rescaled
   * from the logo's 162-unit box onto the 24-unit one. It spans x 2.34..21.66
   * and y 2.00..22.00, the same band the published icons occupy, so the mark
   * needs no special-casing.
   *
   * The four body dots live separately in `starfishDots`, because they have
   * to be FILLED. As strokes they would inherit this path's 1.8 width, which
   * is wider than the dots themselves, and merge into one blob.
   *
   * Absolute throughout, unlike the relative Heroicons paths, because it was
   * produced by baking a transform into the logo's own coordinates.
   */
  starfish: 'M21.403 7.74 C19.698 8.91 18.537 10.231 17.951 11.713 C17.801 12.094 ' +
    '17.853 12.526 18.078 12.869 L20.979 17.272 C21.603 18.22 20.653 19.413 ' +
    '19.593 19.015 C18.273 17.823 16.593 17.195 14.641 16.991 C14.28 16.952 ' +
    '13.921 17.056 13.634 17.277 C11.978 18.553 10.895 19.977 10.418 21.556 ' +
    'C9.711 22.443 8.285 21.907 8.335 20.773 L8.571 15.489 C8.589 15.089 ' +
    '8.407 14.704 8.083 14.468 C6.779 13.517 5.186 13.022 3.397 12.838 ' +
    'C2.63 12.759 2.128 11.962 2.423 11.249 C2.55 10.944 2.808 10.688 3.188 ' +
    '10.583 C4.842 9.91 6.55 9.436 8.314 9.163 C8.639 9.073 8.87 8.783 8.885 ' +
    '8.445 C9.189 6.95 9.205 5.097 9.122 3.12 C9.172 1.986 10.642 1.58 11.264 ' +
    '2.527 C12.098 4.156 13.061 5.653 14.194 6.975 C14.379 7.258 14.726 7.387 ' +
    '15.052 7.298 C16.547 6.65 18.288 6.205 20.177 5.879 C21.269 5.576 22.108 ' +
    '6.851 21.403 7.738 L21.403 7.74 Z',

  /**
   * The starfish's four body dots, FILLED rather than stroked.
   *
   * Drawn as arc pairs from the centres and radii measured off the logo, not
   * as the logo's own bezier blobs, so the radii are legible numbers that can
   * be nudged. They are NOT uniform — 0.513 to 0.843 — and that is the
   * artwork, not sloppiness; the app icon has one noticeably larger dot.
   *
   * Kept at artwork size. Rendered at 1x, 2x and 3x before choosing: the mark
   * is 72 CSS px, so a phone rasterises this at 144 or 216, where these read
   * clearly. Enlarging them to survive 1x made the body look crowded at 3x,
   * which is what almost everyone actually sees.
   *
   * Contains negative numbers, unlike the glyphs: they are arc displacements,
   * not positions. Do not feed this to a 0..24 bounds check written for the
   * stroked paths.
   */
  starfishDots: 'M9.406 12.778 a0.682 0.682 0 1 0 1.364 0 a0.682 0.682 0 1 0 ' +
    '-1.364 0 Z M8.683 10.278 a0.843 0.843 0 1 0 1.686 0 a0.843 0.843 0 1 0 ' +
    '-1.686 0 Z M11.194 11.174 a0.691 0.691 0 1 0 1.382 0 a0.691 0.691 0 1 0 ' +
    '-1.382 0 Z M11.707 13.195 a0.513 0.513 0 1 0 1.026 0 a0.513 0.513 0 1 0 ' +
    '-1.026 0 Z',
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
   * Crab Hunter — the project's own crab, from assets/icon/taxon/
   * taxonomy-crab.svg. FILLED, not stroked; see glyph-crab.ts for the
   * reasoning, the provenance and the one trade-off it carries.
   *
   * It replaced a hand-drawn glyph on 2026-10-06. That one existed only
   * because no vector was thought to exist: "Heroicons has no crab and the
   * brand pack we hold contains no vectors at all, so the original is with
   * Elixel; if it arrives, this is the one to swap." It had been with us the
   * whole time, in the taxon icon set.
   */
  crab: CRAB_GLYPH,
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
  /**
   * Short form of `unit`, for the tier row where three sit side by side.
   * Falls back to `unit`.
   *
   * "10,000 points" wrapped onto two lines in a third of the box width and
   * threw that column out of line with its neighbours; "10,000 pts" does
   * not. Only set where the full unit does not fit.
   */
  unitShort?: string;
  /** Singular unit, for "1 more record and it's yours". */
  one: string;
  /** Imperative used in the Next-up copy: "Earn 100 points to reach Bronze." */
  verb: string;
  /**
   * How the badge is actually scored, for the detail modal.
   *
   * Lives here, beside the thresholds it describes, so the two cannot drift.
   * They have drifted before: `planning/story 8.3.md` was written against the
   * September rules and now states two things that are false — that Crab
   * Hunter excludes hermit crabs and squat lobsters, and that Rare Find's bar
   * is 60. Both changed on 2026-10-06. Copy kept away from the code is copy
   * that goes stale quietly.
   *
   * Second person, one idea per sentence, no jargon — the house style of
   * team-modal and the hub page hints.
   */
  howScored: string;
  /** Bronze, silver, gold. Ascending. */
  thresholds: [number, number, number];
  glyph: string;
  /**
   * Paint the glyph as a FILL instead of a 1.8-unit stroke.
   *
   * For artwork whose shapes are the lines themselves rather than outlines
   * to be stroked. Only the crab is like this; stroking it would draw an
   * outline around each of its lines.
   */
  filled?: boolean;
  /**
   * Size multiplier on top of the mark's shared GLYPH_SCALE. Default 1.
   *
   * Only the crab raises it. Its ink is narrower than the rest (17.3 of its
   * 24-unit box, against roughly 19 to 20) and its lines are thinner, so at
   * the shared scale it reads smaller than its siblings.
   */
  glyphScale?: number;
  /**
   * Thicken a filled glyph by stroking it in its own ink. Default 0.
   *
   * Only the crab uses it, to bring its thin artwork lines up toward the
   * 1.8 stroke every other glyph carries. A stroke grows a filled shape on
   * every side, so this closes gaps as it rises; see the badge entry for
   * where that starts to bite.
   */
  bulk?: number;
  /**
   * Optional filled path drawn over the glyph, in the same ink.
   *
   * Only the starfish uses it, for its body dots. Anything smaller than the
   * 1.8-unit stroke has to be filled or it disappears into its own outline.
   */
  detail?: string;
}

export const BADGES: BadgeDefinition[] = [
  {
    // No longer a count of records: Ben's doc redefines Rock Pooler as the
    // SUM of rarity points across research-grade records. The same figure
    // appears in the at-a-glance row above, which the client accepted.
    key: 'points', name: 'Rock Pooler', recognises: 'rarity points earned',
    unit: 'points', unitShort: 'pts', one: 'point', verb: 'Earn',
    howScored:
      'Rarer finds score more points than common ones. Points are added ' +
      'once your find has been agreed.',
    thresholds: [100, 1000, 10000], glyph: GLYPHS['starfish'],
    detail: GLYPHS['starfishDots'],
  },
  {
    key: 'species', name: 'Naturalist', recognises: 'different species found',
    unit: 'species', one: 'species', verb: 'Find',
    // The second sentence is leaf pruning in plain words. Without it a
    // participant who refines "a crab" to "shore crab" sees their species
    // count stay put and reasonably assumes something is broken.
    howScored:
      'Different species across the whole project, counted once each. Pin a ' +
      'record down to a species later and it still counts once.',
    thresholds: [25, 100, 250], glyph: GLYPHS['lens'],
  },
  {
    key: 'events', name: 'Regular', recognises: 'events attended',
    unit: 'events', one: 'event', verb: 'Attend',
    howScored:
      'Separate events you have recorded at. Turning up is what counts, so ' +
      'every record counts here, agreed or not.',
    thresholds: [2, 5, 10], glyph: GLYPHS['cal'],
  },
  {
    key: 'hubs', name: 'Wanderer', recognises: 'different hubs visited',
    unit: 'hubs', one: 'hub', verb: 'Visit',
    howScored:
      'Different hubs you have recorded at. Every record counts here too, ' +
      'agreed or not.',
    thresholds: [2, 3, 5], glyph: GLYPHS['pin'],
  },
  {
    key: 'crabs', name: 'Crab Hunter', recognises: 'different crab species',
    unit: 'crab species', unitShort: 'species', one: 'crab species', verb: 'Find',
    // SAYS HERMIT CRABS COUNT, because they do. Anomura was added alongside
    // Brachyura on 2026-10-06, and nine of the 27 species in Ben's list are
    // Anomura. planning/story 8.3.md still says the opposite; it is wrong.
    howScored:
      'Hermit crabs, squat lobsters and porcelain crabs all count. Records ' +
      'have to be agreed and named to a species.',
    // 1.35 lands it at 68% of the disc where the rest sit at 50%. It needs
    // the extra because its ink is narrower and its lines thinner, so it
    // reads smaller than its siblings at a matched scale.
    //
    // THE CEILING IS 1.51. Its ink is 17.3 x 20 units centred in the box, so
    // the bbox corner sits 13.22 units from the middle, and 13.22 * 1.4 * b
    // reaches the disc's 28-unit radius at b = 1.51. Past that the claws and
    // legs cross into the progress ring. 1.5 still looks fine because no ink
    // sits exactly at the corner; 1.65 crowds the edge and goes cramped at
    // 72px. Rendered at 60, 68, 75 and 82% before choosing.
    //
    // `bulk` thickens it toward the set's weight: its artwork lines are
    // ~0.68 glyph units against the others' 1.8 stroke, so even at the
    // larger scale it renders about half as heavy. 0.35 closes most of that
    // gap. IT CANNOT GO MUCH FURTHER: a stroke grows a filled shape on every
    // side, so the legs, which sit close together, start merging around 0.5
    // and are a single blob by 0.65. Rendered at 0, 0.2, 0.35, 0.5 and 0.65.
    thresholds: [5, 10, 20], glyph: GLYPHS['crab'], filled: true,
    glyphScale: 1.35, bulk: 0.35,
  },
  {
    key: 'rare', name: 'Rare Find', recognises: 'uncommon species found',
    unit: 'uncommon species', unitShort: 'species', one: 'uncommon species',
    verb: 'Find',
    // "50 or more", matching RARE_AT in functions/src/badges.ts. story 8.3
    // says 60; that was true until 2026-10-06 and is not any more. If the
    // server bar moves again, this sentence moves with it.
    howScored:
      'Species scoring 50 or more on the rarity scale, which runs 1 to 100. ' +
      'Each counts once, and has to be agreed.',
    thresholds: [1, 5, 10], glyph: GLYPHS['star'],
  },
];

/**
 * What "agreed" means, shown in the detail modal under the scoring copy.
 *
 * ON LOAN FROM verify-strip, which deliberately dropped it — see its class
 * docstring: "The explanation it lost was the useful half of it, and the
 * piece a participant can misread: that somebody ELSE has to agree with the
 * ID. That belongs in the badge help modal (story 8.3), not in a strip."
 * planning/story 8.4.md:203 repeats the warning. This is that home.
 *
 * IT IS ONE SENTENCE, NOT THE THREE story 8.3 listed. The other two — that
 * counts cover your whole history, and that a tier is never taken away — are
 * already in `MePage.footnote`, directly under the grid this modal opens
 * from. Repeating them in all six modals was duplication, and it was what
 * pushed the box past the viewport.
 *
 * The box must not scroll (client, 2026-10-06), so every line here is paying
 * rent. Which badges wait for agreement is no longer stated here either:
 * each badge's own `howScored` says it, and Regular and Wanderer say
 * "agreed or not" in as many words.
 */
export const AGREED_NOTE =
  '“Agreed” means somebody else on iNaturalist has confirmed your ' +
  'find.';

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
 * Everything the state document can tell us, which is the six badge
 * measurements plus one more.
 *
 * `records` is a plain count of records at any grade. NO BADGE USES IT —
 * Rock Pooler counts rarity points as of 2026-10-06. It survives because the
 * at-a-glance row shows a record count and falls back to our own figure when
 * iNaturalist is unreachable, and dropping it would silently zero that
 * headline rather than degrade it.
 */
export interface ParticipantTotals extends BadgeValues {
  records: number;
}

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
export function valuesFromBadgeState(state: StoredBadgeState): ParticipantTotals {
  const counts = Object.keys(state.recordsByEvent ?? {})
    .map((k) => (state.recordsByEvent as Record<string, number>)[k]);
  const points = Object.keys(state.pointsByEvent ?? {})
    .map((k) => (state.pointsByEvent as Record<string, number>)[k]);

  return {
    points: points.reduce((n, v) => n + (v ?? 0), 0),
    // Not a badge. The headline row's fallback — see ParticipantTotals.
    records: counts.reduce((n, v) => n + (v ?? 0), 0),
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
   * `progressText` split so the card can set the two halves apart.
   *
   * `figure` is the numbers alone ("12 of 25", or "1,240" at gold) and
   * `noun` the unit under it. The card wants the figure big and the noun
   * small on its own line; as one string it wrapped wherever it happened to
   * run out of width, which put "uncommon" and "species" on separate lines
   * and read as a mistake. `progressText` stays for the places that want
   * the whole thing in a sentence: the card's accessible name, and the
   * modal's standing line.
   */
  figure: string;
  noun: string;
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
      figure: gold ? fmt(value) : `${fmt(value)} of ${fmt(next as number)}`,
      noun: b.unit,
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
