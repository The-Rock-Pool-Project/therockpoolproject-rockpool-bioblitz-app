import {
  AGREED_NOTE,
  BADGES,
  GLYPHS,
  deriveBadges,
  pruneToLeaves,
  summariseBadges,
  valuesFromBadgeState,
} from './badges';

/**
 * Badge display arithmetic.
 *
 * The thresholds here are the client's, from "BRPC Badge levels" (Ben Holt,
 * 2026-10-05). They are duplicated in `functions/src/badges.ts`, which does
 * the awarding, so the first test pins the two together: if someone changes
 * one ladder and not the other, a participant sees a tier the server has not
 * granted, or holds one the screen will not show.
 */

/** Everything at zero, overridden per test. */
const none = { points: 0, species: 0, events: 0, hubs: 0, crabs: 0, rare: 0 };
const badge = (values: Partial<typeof none>, key: string) =>
  deriveBadges({ ...none, ...values }).find((b) => b.key === key)!;

describe('BADGES', () => {
  it('carries the thresholds published in the client doc', () => {
    // Change these only against a new doc from the client, never to make a
    // badge feel better. Two of them are deliberately above what anyone has
    // achieved: Crab Hunter gold is 20 against a project best of 11, and
    // Naturalist gold is 250 against just over 200.
    const tiers = (key: string) => [...BADGES.find((b) => b.key === key)!.thresholds];
    expect(tiers('points')).toEqual([100, 1000, 10000]);
    expect(tiers('species')).toEqual([25, 100, 250]);
    expect(tiers('events')).toEqual([2, 5, 10]);
    expect(tiers('hubs')).toEqual([2, 3, 5]);
    expect(tiers('crabs')).toEqual([5, 10, 20]);
    expect(tiers('rare')).toEqual([1, 5, 10]);
  });

  it('gives Rock Pooler the brand starfish, drawn inside the 24-unit box', () => {
    // The one glyph that is not a Heroicon, at the client's request. It was
    // produced by baking a transform into the logo's own 162-unit
    // coordinates, so every number in it is absolute. Re-exporting from
    // logo-color.svg without re-baking that transform would leave the path
    // at logo scale, where it would draw far outside the disc and simply
    // vanish from the card rather than error.
    const d = BADGES.find((b) => b.key === 'points')!.glyph;
    expect(d).toBe(GLYPHS['starfish']);

    const numbers = (d.match(/-?\d*\.?\d+/g) ?? []).map(Number);
    expect(numbers.length).toBeGreaterThan(0);
    expect(numbers.filter((n) => n < 0 || n > 24)).toEqual([]);
  });

  it('boosts only the crab, and only enough to match its siblings', () => {
    // Its ink is narrower than the rest and its lines thinner, so at the
    // shared scale it reads smaller even though its box is the same size.
    // The boost makes it LOOK the same size, not bigger.
    const boosted = BADGES.filter((b) => b.glyphScale);
    expect(boosted.map((b) => b.key)).toEqual(['crabs']);
    expect(boosted[0].glyphScale).toBe(1.35);
  });

  it('keeps the crab boost under the geometric ceiling', () => {
    // The crab's ink is 17.3 x 20 units centred in its box, so its bbox
    // corner is 13.22 units out. At GLYPH_SCALE 1.4 that corner reaches the
    // disc's 28-unit radius at a boost of 1.51, past which the claws and
    // legs cross into the progress ring.
    const boost = BADGES.find((b) => b.key === 'crabs')!.glyphScale ?? 1;
    expect(boost).toBeLessThan(1.51);
  });

  it('thickens only the crab, and stops short of merging its legs', () => {
    // A stroke grows a filled shape on every side, so bulk closes the gaps
    // between the crab's legs as it rises: they start merging around 0.5
    // and are one blob by 0.65.
    const bulked = BADGES.filter((b) => b.bulk);
    expect(bulked.map((b) => b.key)).toEqual(['crabs']);
    expect(bulked[0].bulk).toBeLessThan(0.5);
  });

  it('only ever bulks a glyph that is filled', () => {
    // Bulk is a stroke on a filled shape. On a stroked glyph it would fight
    // the 1.8 stroke-width rather than add to it.
    expect(BADGES.filter((b) => b.bulk && !b.filled)).toEqual([]);
  });

  it('fills the crab and strokes everything else', () => {
    // The crab is the project's own artwork, where the shapes ARE the lines.
    // Stroking it would draw an outline around each line rather than the
    // line itself, which looks like a crab-shaped ghost.
    expect(BADGES.filter((b) => b.filled).map((b) => b.key)).toEqual(['crabs']);
  });

  it('keeps the crab inside the 24-unit box after its rescale', () => {
    // Taken from a 73-unit source file and rescaled by baking a transform
    // into its coordinates. Re-exporting it without that step would leave
    // the path at source scale, drawing far outside the disc and vanishing
    // from the card rather than erroring.
    const d = BADGES.find((b) => b.key === 'crabs')!.glyph;
    const numbers = (d.match(/-?\d*\.?\d+/g) ?? []).map(Number);
    expect(numbers.length).toBeGreaterThan(0);
    expect(numbers.filter((n) => n < 0 || n > 24)).toEqual([]);
  });

  it('gives the starfish filled dots, and gives nothing else a detail path', () => {
    // The dots must be FILLED. Every other glyph is an outline stroked at
    // 1.8 units, and the dots are 1.0 to 1.7 units across, so stroking them
    // would merge all four into one blob inside the starfish body.
    const withDetail = BADGES.filter((b) => b.detail);
    expect(withDetail.map((b) => b.key)).toEqual(['points']);
    expect(withDetail[0].detail).toBe(GLYPHS['starfishDots']);

    // Four dots, so four subpaths.
    expect((GLYPHS['starfishDots'].match(/M/g) ?? []).length).toBe(4);
  });

  it('describes Rock Pooler in points, not records', () => {
    // It counted records until 2026-10-06. Copy left behind would tell a
    // participant to "Make 100 records" for a badge measuring rarity points.
    const rp = BADGES.find((b) => b.key === 'points')!;
    expect(rp.name).toBe('Rock Pooler');
    expect(rp.unit).toBe('points');
    expect(rp.verb).toBe('Earn');
  });
});

describe('howScored copy', () => {
  it('gives every badge an explanation, and keeps it short', () => {
    // The detail modal renders this for whichever badge was tapped, so a
    // missing one is a blank section rather than an error.
    //
    // The CEILING is what matters now: the box must fit without scrolling
    // (client, 2026-10-06), and this sentence is the only part of it that
    // varies by badge. Around 130 characters is three lines at 390px, which
    // is what the layout has room for.
    for (const b of BADGES) {
      expect(b.howScored).withContext(b.key).toBeTruthy();
      expect(b.howScored.length).withContext(b.key).toBeGreaterThan(40);
      expect(b.howScored.length).withContext(b.key).toBeLessThan(135);
    }
  });

  it('says hermit crabs COUNT, because they do', () => {
    // Anomura was added beside Brachyura on 2026-10-06. planning/story 8.3.md
    // still says hermit crabs and squat lobsters are excluded; it predates
    // the change and is wrong. This is the assertion that stops that stale
    // sentence being copied back in.
    const crab = BADGES.find((b) => b.key === 'crabs')!.howScored;
    expect(crab).toContain('Hermit crabs');
    expect(crab).not.toContain('do not count');
  });

  it('quotes the rarity bar the server actually uses', () => {
    // RARE_AT in functions/src/badges.ts is 50. It was 60 until 2026-10-06,
    // and story 8.3 still says 60. If the server bar moves, this fails and
    // the sentence gets moved with it.
    expect(BADGES.find((b) => b.key === 'rare')!.howScored).toContain('50 or more');
  });

  it('only promises verification where the badge actually requires it', () => {
    // Regular and Wanderer count every record whatever its grade. Telling a
    // participant otherwise would have them waiting for an agreement that
    // was never needed.
    for (const key of ['events', 'hubs']) {
      expect(BADGES.find((b) => b.key === key)!.howScored)
        .withContext(key).toContain('agreed or not');
    }
  });
});

describe('AGREED_NOTE', () => {
  it('explains that somebody ELSE has to agree', () => {
    // The line verify-strip dropped and parked here on purpose: "the piece a
    // participant can misread: that somebody ELSE has to agree with the ID.
    // That belongs in the badge help modal (story 8.3), not in a strip."
    expect(AGREED_NOTE).toContain('somebody else');
  });

  it('stays short enough not to push the box into scrolling', () => {
    // The modal must fit without scrolling (client, 2026-10-06). This note
    // appears on all six, so a sentence added here costs six screens.
    expect(AGREED_NOTE.length).toBeLessThan(90);
  });
});

describe('deriveBadges', () => {
  it('is unearned below bronze', () => {
    const b = badge({ points: 99 }, 'points');
    expect(b.tier).toBe(0);
    expect(b.tierText).toBe('');
    expect(b.nextTier).toBe('Bronze');
    expect(b.remaining).toBe(1);
  });

  it('awards ON the threshold, not past it', () => {
    expect(badge({ points: 100 }, 'points').tier).toBe(1);
    expect(badge({ points: 1000 }, 'points').tier).toBe(2);
    expect(badge({ points: 10000 }, 'points').tier).toBe(3);
  });

  it('names the tier HELD, not the one being worked toward', () => {
    // A grid full of "Bronze next" reads as a list of failures, which is the
    // opposite of what the screen is for.
    const b = badge({ species: 142 }, 'species');
    expect(b.tierText).toBe('Silver');
    expect(b.nextTier).toBe('Gold');
  });

  it('groups thousands so 10,000 is readable', () => {
    expect(badge({ points: 1240 }, 'points').progressText)
      .toBe('1,240 of 10,000 points');
  });

  it('splits the progress into a figure and a noun for the card', () => {
    // The card sets these two apart in size and stacks them. As one string
    // it wrapped wherever width ran out, which split "uncommon species"
    // across two lines and read as a mistake.
    const b = badge({ rare: 2 }, 'rare');
    expect(b.figure).toBe('2 of 5');
    expect(b.noun).toBe('uncommon species');
    // The whole sentence survives for the accessible name and the modal.
    expect(b.progressText).toBe('2 of 5 uncommon species');
  });

  it('drops the "of" from the figure at gold', () => {
    const b = badge({ species: 400 }, 'species');
    expect(b.figure).toBe('400');
    expect(b.noun).toBe('species');
  });

  it('drops the "of" at gold and still groups', () => {
    const b = badge({ points: 12500 }, 'points');
    expect(b.gold).toBe(true);
    expect(b.progressText).toBe('12,500 points');
    expect(b.next).toBeUndefined();
    expect(b.remaining).toBe(0);
    expect(b.prog).toBe(1);
  });

  it('leaves small numbers ungrouped', () => {
    expect(badge({ species: 12 }, 'species').progressText).toBe('12 of 25 species');
  });

  it('measures progress against the NEXT threshold, not gold', () => {
    // 50 points is halfway to bronze (100), not 0.5% of the way to gold.
    expect(badge({ points: 50 }, 'points').prog).toBe(0.5);
  });

  it('treats a missing value as zero rather than NaN', () => {
    const b = deriveBadges({}).find((x) => x.key === 'points')!;
    expect(b.value).toBe(0);
    expect(b.prog).toBe(0);
    expect(b.progressText).toBe('0 of 100 points');
  });

  it('returns one entry per badge, in definition order', () => {
    expect(deriveBadges(none).map((b) => b.key)).toEqual(BADGES.map((b) => b.key));
  });
});

describe('pruneToLeaves', () => {
  it('drops an ancestor when a descendant was also recorded', () => {
    expect(pruneToLeaves({
      '52523': '48460/47120/121639/52522',
      '52522': '48460/47120/121639',
    })).toBe(1);
  });

  it('keeps siblings, which share an ancestor but not a line', () => {
    expect(pruneToLeaves({ '52523': '48460/121639', '120553': '48460/121639' })).toBe(2);
  });

  it('does NOT let a taxon prune itself', () => {
    // If iNat ever included a taxon in its own ancestry, every species count
    // would read zero. That looks like an empty database, not a bug.
    expect(pruneToLeaves({
      '52523': '48460/121639/52523',
      '120553': '48460/121639/120553',
    })).toBe(2);
  });

  it('handles none, one, and a missing ancestry', () => {
    expect(pruneToLeaves({})).toBe(0);
    expect(pruneToLeaves({ '52523': '48460/121639' })).toBe(1);
    expect(pruneToLeaves({ '52523': '', '120553': '' })).toBe(2);
  });
});

describe('valuesFromBadgeState', () => {
  it('sums POINTS, not record counts', () => {
    const v = valuesFromBadgeState({
      recordsByEvent: { a: 12, b: 3 },
      pointsByEvent: { a: 340, b: 85 },
    });
    expect(v.points).toBe(425);
  });

  it('counts events from records, which are ALL grades', () => {
    // An event where nothing was verified scores zero points and must still
    // count as an event attended. Reading events off pointsByEvent would
    // quietly stop Regular working for unverified participants.
    const v = valuesFromBadgeState({
      recordsByEvent: { a: 12, b: 7 },
      pointsByEvent: { a: 340, b: 0 },
    });
    expect(v.events).toBe(2);
  });

  it('does not count an event with no records', () => {
    expect(valuesFromBadgeState({ recordsByEvent: { a: 5, b: 0 } }).events).toBe(1);
  });

  it('leaf-prunes the species count', () => {
    const v = valuesFromBadgeState({
      speciesTaxa: { '52523': '48460/121639', '121639': '48460' },
    });
    expect(v.species).toBe(1);
  });

  it('falls back to the legacy list until a rebuild runs', () => {
    expect(valuesFromBadgeState({ species: [1, 2, 3] }).species).toBe(3);
  });

  it('does not collapse the count mid-migration when both shapes exist', () => {
    // Between the deploy and a rebuild, speciesTaxa holds only the events
    // synced since. Taking it over the complete legacy list would drop an
    // established participant's figure while their tier stayed on screen.
    expect(valuesFromBadgeState({
      species: [1, 2, 3, 4, 5],
      speciesTaxa: { '52523': '48460/121639', '121639': '48460' },
    }).species).toBe(5);
  });

  it('keeps a plain record count that no badge uses', () => {
    // The at-a-glance row shows records and falls back to this when
    // iNaturalist is unreachable. Rock Pooler stopped counting records on
    // 2026-10-06, so without this the headline would silently read zero.
    const v = valuesFromBadgeState({
      recordsByEvent: { a: 12, b: 3 },
      pointsByEvent: { a: 340, b: 85 },
    });
    expect(v.records).toBe(15);
    expect(v.points).toBe(425);
  });

  it('reads all zeroes from an empty document rather than throwing', () => {
    expect(valuesFromBadgeState({})).toEqual({
      points: 0, records: 0, species: 0, events: 0, hubs: 0, crabs: 0, rare: 0,
    });
  });
});

describe('summariseBadges', () => {
  it('counts a brand-new participant as new', () => {
    const s = summariseBadges(deriveBadges(none));
    expect(s.isNewParticipant).toBe(true);
    expect(s.tiersEarned).toBe(0);
    expect(s.badgesStarted).toBe(0);
    expect(s.totalTiers).toBe(18);
  });

  it('sums tiers across badges', () => {
    // The mock fixture: two golds, two silvers, one bronze, one unearned.
    const s = summariseBadges(deriveBadges({
      points: 1240, species: 142, events: 12, hubs: 5, crabs: 3, rare: 2,
    }));
    expect(s.tiersEarned).toBe(3 + 3 + 2 + 2 + 0 + 1);
    expect(s.goldCount).toBe(2);
    expect(s.badgesStarted).toBe(5);
    expect(s.isNewParticipant).toBe(false);
  });

  it('is not "new" once a single bronze is held', () => {
    const s = summariseBadges(deriveBadges({ ...none, rare: 1 }));
    expect(s.isNewParticipant).toBe(false);
    expect(s.tiersEarned).toBe(1);
  });
});
