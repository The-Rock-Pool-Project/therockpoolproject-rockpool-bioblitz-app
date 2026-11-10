import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';

import {
  loadDatasetFromJson,
  RawObservation,
  scoreObservations,
  ScoringDataset,
} from '../src';

// Synthetic taxonomy for tests. Mirrors spec html:100-137 scenarios.
//   Animalia (1)
//   ├─ Crustacea (10)
//   │   └─ Crab (100)
//   │       ├─ Shore crab (101)
//   │       └─ Velvet swimming crab (102)
//   ├─ Mollusca (20)
//   │   └─ Snail (200)
//   └─ Plantae (30)
//       └─ Seaweed (300)
const ANC = {
  crab: '1/10',
  shoreCrab: '1/10/100',
  velvetSwimmingCrab: '1/10/100',
  snail: '1/20',
  seaweed: '1/30',
};
const TID = {
  crab: 100,
  shoreCrab: 101,
  velvetSwimmingCrab: 102,
  snail: 200,
  seaweed: 300,
};

const PTS = {
  [TID.crab]: 5,
  [TID.shoreCrab]: 15,
  [TID.velvetSwimmingCrab]: 20,
  [TID.snail]: 10,
  [TID.seaweed]: 7,
};

function makeDataset(fallback = 0): ScoringDataset {
  const rows = Object.entries(PTS).map(([id, pts]) => ({
    taxonId: Number(id),
    points: pts,
  }));
  return loadDatasetFromJson(rows, 'test-v1', fallback);
}

// Default fields for building an observation; spread + override per test.
function obs(o: Partial<RawObservation> & { id: string; taxonId: number; taxonAncestry: string }): RawObservation {
  return {
    userId: o.userId ?? 'userA',
    teamId: o.teamId ?? null,
    communityTaxonId: o.communityTaxonId ?? null,
    communityTaxonAncestry: o.communityTaxonAncestry ?? null,
    observedAt: o.observedAt ?? '2026-04-01T10:00:00Z',
    ...o,
  };
}

describe('scoreObservations — spec scenarios (html:112-137)', () => {
  const dataset = makeDataset();

  it('Scenario 1: Crab then Shore crab by same user → only Shore crab counts', () => {
    const observations: RawObservation[] = [
      obs({ id: 'o1', taxonId: TID.crab, taxonAncestry: ANC.crab, observedAt: '2026-04-01T10:00:00Z' }),
      obs({ id: 'o2', taxonId: TID.shoreCrab, taxonAncestry: ANC.shoreCrab, observedAt: '2026-04-01T10:05:00Z' }),
    ];
    const result = scoreObservations(observations, dataset);
    const u = result.perUser.get('userA')!;
    assert.equal(u.total, PTS[TID.shoreCrab]);
    assert.equal(u.kept.length, 1);
    assert.equal(u.kept[0].taxonId, TID.shoreCrab);
    const prunedCrab = u.pruned.find((p) => p.obsId === 'o1' && p.branch === 'total');
    assert.ok(prunedCrab, 'Crab should be pruned in total branch');
    assert.equal(prunedCrab!.reason.kind, 'pruned-by-leaf');
    if (prunedCrab!.reason.kind === 'pruned-by-leaf') {
      assert.equal(prunedCrab!.reason.coveringTaxonId, TID.shoreCrab);
      assert.equal(prunedCrab!.reason.coveringObsId, 'o2');
    }
  });

  it('Scenario 2: Shore crab + Velvet swimming crab (different leaves, shared parent) → both count', () => {
    const observations: RawObservation[] = [
      obs({ id: 'o1', taxonId: TID.shoreCrab, taxonAncestry: ANC.shoreCrab }),
      obs({ id: 'o2', taxonId: TID.velvetSwimmingCrab, taxonAncestry: ANC.velvetSwimmingCrab }),
    ];
    const result = scoreObservations(observations, dataset);
    const u = result.perUser.get('userA')!;
    assert.equal(u.total, PTS[TID.shoreCrab] + PTS[TID.velvetSwimmingCrab]);
    assert.equal(u.kept.length, 2);
  });

  it('Scenario 3: Crab + Shore crab + Snail → Shore crab + Snail', () => {
    const observations: RawObservation[] = [
      obs({ id: 'o1', taxonId: TID.crab, taxonAncestry: ANC.crab }),
      obs({ id: 'o2', taxonId: TID.shoreCrab, taxonAncestry: ANC.shoreCrab }),
      obs({ id: 'o3', taxonId: TID.snail, taxonAncestry: ANC.snail }),
    ];
    const result = scoreObservations(observations, dataset);
    const u = result.perUser.get('userA')!;
    assert.equal(u.total, PTS[TID.shoreCrab] + PTS[TID.snail]);
    assert.equal(u.kept.length, 2);
    assert.ok(u.kept.every((k) => k.taxonId !== TID.crab));
  });

  it('Scenario 4: Crab + Seaweed + Snail → all three count (distinct branches)', () => {
    const observations: RawObservation[] = [
      obs({ id: 'o1', taxonId: TID.crab, taxonAncestry: ANC.crab }),
      obs({ id: 'o2', taxonId: TID.seaweed, taxonAncestry: ANC.seaweed }),
      obs({ id: 'o3', taxonId: TID.snail, taxonAncestry: ANC.snail }),
    ];
    const result = scoreObservations(observations, dataset);
    const u = result.perUser.get('userA')!;
    assert.equal(u.total, PTS[TID.crab] + PTS[TID.seaweed] + PTS[TID.snail]);
    assert.equal(u.kept.length, 3);
  });
});

describe('scoreObservations — algorithm edge cases', () => {
  const dataset = makeDataset();

  it('Dedup: same taxon twice by same user → one kept, second tagged duplicate-taxon', () => {
    const observations: RawObservation[] = [
      obs({ id: 'o1', taxonId: TID.snail, taxonAncestry: ANC.snail, observedAt: '2026-04-01T10:00:00Z' }),
      obs({ id: 'o2', taxonId: TID.snail, taxonAncestry: ANC.snail, observedAt: '2026-04-01T10:05:00Z' }),
    ];
    const result = scoreObservations(observations, dataset);
    const u = result.perUser.get('userA')!;
    assert.equal(u.total, PTS[TID.snail]);
    assert.equal(u.kept.length, 1);
    assert.equal(u.kept[0].obsId, 'o1');
    const dup = u.pruned.find((p) => p.obsId === 'o2' && p.branch === 'total');
    assert.ok(dup);
    assert.equal(dup!.reason.kind, 'duplicate-taxon');
    if (dup!.reason.kind === 'duplicate-taxon') {
      assert.equal(dup!.reason.firstObsId, 'o1');
    }
  });

  it('Team aggregation: userA Crab + userB Shore crab → team total only counts Shore crab', () => {
    const observations: RawObservation[] = [
      obs({
        id: 'oA',
        userId: 'userA',
        teamId: 'team1',
        taxonId: TID.crab,
        taxonAncestry: ANC.crab,
      }),
      obs({
        id: 'oB',
        userId: 'userB',
        teamId: 'team1',
        taxonId: TID.shoreCrab,
        taxonAncestry: ANC.shoreCrab,
      }),
    ];
    const result = scoreObservations(observations, dataset);
    const team = result.perTeam.get('team1')!;
    assert.equal(team.total, PTS[TID.shoreCrab]);
    // Per-user totals still count their own obs pre-team-prune.
    assert.equal(result.perUser.get('userA')!.total, PTS[TID.crab]);
    assert.equal(result.perUser.get('userB')!.total, PTS[TID.shoreCrab]);
  });

  it('Verified branch: obs with communityTaxonId=null excluded, flagged no-community-taxon', () => {
    const observations: RawObservation[] = [
      obs({
        id: 'o1',
        taxonId: TID.shoreCrab,
        taxonAncestry: ANC.shoreCrab,
        communityTaxonId: null,
      }),
      obs({
        id: 'o2',
        taxonId: TID.snail,
        taxonAncestry: ANC.snail,
        communityTaxonId: TID.snail,
        communityTaxonAncestry: ANC.snail,
      }),
    ];
    const result = scoreObservations(observations, dataset);
    const u = result.perUser.get('userA')!;
    assert.equal(u.total, PTS[TID.shoreCrab] + PTS[TID.snail]);
    assert.equal(u.verified, PTS[TID.snail]);
    const ncf = u.pruned.find((p) => p.obsId === 'o1' && p.branch === 'verified');
    assert.ok(ncf);
    assert.equal(ncf!.reason.kind, 'no-community-taxon');
  });

  it('Community taxon points override author taxon points (app.R:453-459 parity)', () => {
    // Author IDd as Crab (5 pts) but community says Shore crab (15 pts).
    const observations: RawObservation[] = [
      obs({
        id: 'o1',
        taxonId: TID.crab,
        taxonAncestry: ANC.crab,
        communityTaxonId: TID.shoreCrab,
        communityTaxonAncestry: ANC.shoreCrab,
      }),
    ];
    const result = scoreObservations(observations, dataset);
    const u = result.perUser.get('userA')!;
    assert.equal(u.total, PTS[TID.shoreCrab]);
    assert.equal(u.kept[0].source, 'communityTaxon');
    assert.equal(u.kept[0].points, PTS[TID.shoreCrab]);
    // Verified branch uses communityTaxonId directly.
    assert.equal(u.verified, PTS[TID.shoreCrab]);
    assert.equal(u.keptVerified[0].taxonId, TID.shoreCrab);
  });

  it('Unknown taxon → fallbackUnknown (0) applied, source=fallback, STILL COUNTED', () => {
    const observations: RawObservation[] = [
      obs({ id: 'o1', taxonId: 99999, taxonAncestry: '1/99' }),
    ];
    const result = scoreObservations(observations, dataset);
    const u = result.perUser.get('userA')!;
    // The fallback became 0 on 2026-10-08 (client decision). A zero total is
    // now ambiguous on its own — it is also what a DROPPED record would give
    // — so the kept-length and source assertions are what prove the
    // observation was counted and merely scored nothing.
    assert.equal(u.kept.length, 1, 'fallback obs is kept, not discarded');
    assert.equal(u.total, 0);
    assert.equal(u.kept[0].source, 'fallback');
    assert.equal(u.kept[0].points, 0);
  });

  it('Empty input → empty result, no crash', () => {
    const result = scoreObservations([], makeDataset());
    assert.equal(result.perUser.size, 0);
    assert.equal(result.perTeam.size, 0);
    assert.equal(result.perTaxon.size, 0);
    assert.equal(result.datasetVersion, 'test-v1');
  });
});

// June 2026 client clarification: when a leaf taxon misses the dataset and
// its rank is subspecies / variety / complex, walk one level up the ancestry
// chain. Other missing-taxon ranks (species, etc.) still get the 0
// fallback unchanged.
describe('scoreObservations — rank-aware parent walk for missing taxa', () => {
  const dataset = makeDataset();
  // Synthetic subspecies whose immediate parent IS Shore crab (15 pts).
  const subspeciesTaxonId = 1011;
  const subspeciesAncestry = `${ANC.shoreCrab}/${TID.shoreCrab}`;

  it('Subspecies not in dataset → parent IS in dataset → parent\'s points (source=taxonParent)', () => {
    const observations: RawObservation[] = [
      obs({
        id: 'o1',
        taxonId: subspeciesTaxonId,
        taxonAncestry: subspeciesAncestry,
        taxonRank: 'subspecies',
      }),
    ];
    const result = scoreObservations(observations, dataset);
    const u = result.perUser.get('userA')!;
    assert.equal(u.total, PTS[TID.shoreCrab]);
    assert.equal(u.kept[0].source, 'taxonParent');
    assert.equal(u.kept[0].points, PTS[TID.shoreCrab]);
  });

  it('Variety not in dataset → parent IS in dataset → parent\'s points', () => {
    const observations: RawObservation[] = [
      obs({
        id: 'o1',
        taxonId: subspeciesTaxonId,
        taxonAncestry: subspeciesAncestry,
        taxonRank: 'variety',
      }),
    ];
    const u = scoreObservations(observations, dataset).perUser.get('userA')!;
    assert.equal(u.total, PTS[TID.shoreCrab]);
    assert.equal(u.kept[0].source, 'taxonParent');
  });

  it('Complex not in dataset → parent IS in dataset → parent\'s points', () => {
    const observations: RawObservation[] = [
      obs({
        id: 'o1',
        taxonId: subspeciesTaxonId,
        taxonAncestry: subspeciesAncestry,
        taxonRank: 'complex',
      }),
    ];
    const u = scoreObservations(observations, dataset).perUser.get('userA')!;
    assert.equal(u.total, PTS[TID.shoreCrab]);
    assert.equal(u.kept[0].source, 'taxonParent');
  });

  it('Subspecies whose parent ALSO misses dataset → 0 fallback (only one level walked)', () => {
    const observations: RawObservation[] = [
      obs({
        id: 'o1',
        taxonId: subspeciesTaxonId,
        // Parent 9999 not in dataset.
        taxonAncestry: '1/10/9999',
        taxonRank: 'subspecies',
      }),
    ];
    const u = scoreObservations(observations, dataset).perUser.get('userA')!;
    assert.equal(u.kept.length, 1, 'fallback obs is kept, not discarded');
    assert.equal(u.total, 0);
    assert.equal(u.kept[0].source, 'fallback');
  });

  it('Species (NOT fine-rank) missing from dataset → 0 fallback, no walk', () => {
    const observations: RawObservation[] = [
      obs({
        id: 'o1',
        taxonId: subspeciesTaxonId,
        taxonAncestry: subspeciesAncestry,
        taxonRank: 'species',
      }),
    ];
    const u = scoreObservations(observations, dataset).perUser.get('userA')!;
    assert.equal(u.kept.length, 1, 'fallback obs is kept, not discarded');
    assert.equal(u.total, 0);
    assert.equal(u.kept[0].source, 'fallback');
  });

  it('Missing rank field → no walk → 0 (backwards compat: legacy obs docs)', () => {
    const observations: RawObservation[] = [
      obs({
        id: 'o1',
        taxonId: subspeciesTaxonId,
        taxonAncestry: subspeciesAncestry,
        // taxonRank intentionally absent
      }),
    ];
    const u = scoreObservations(observations, dataset).perUser.get('userA')!;
    assert.equal(u.kept.length, 1, 'fallback obs is kept, not discarded');
    assert.equal(u.total, 0);
    assert.equal(u.kept[0].source, 'fallback');
  });

  it('Community taxon: subspecies not in dataset → community-parent points (source=communityTaxonParent)', () => {
    const observations: RawObservation[] = [
      obs({
        id: 'o1',
        // Author taxon happens to hit dataset directly; community is a finer
        // subspecies that doesn't — community-parent should win because
        // community takes precedence.
        taxonId: TID.crab,
        taxonAncestry: ANC.crab,
        communityTaxonId: subspeciesTaxonId,
        communityTaxonAncestry: subspeciesAncestry,
        communityTaxonRank: 'subspecies',
      }),
    ];
    const u = scoreObservations(observations, dataset).perUser.get('userA')!;
    assert.equal(u.total, PTS[TID.shoreCrab]);
    assert.equal(u.kept[0].source, 'communityTaxonParent');
    assert.equal(u.verified, PTS[TID.shoreCrab]);
    assert.equal(u.keptVerified[0].source, 'communityTaxonParent');
  });
});

/**
 * The unknown-taxon fallback, split by quality grade (client, 2026-11-10:
 * "Yes it should be 200 points now it's reached research grade").
 *
 * History, because the value has moved twice. `app.R:440-460` scored any
 * taxon missing from the rarity list as 200 — deliberately out of range on a
 * 1-100 scale, a sentinel for "unknown rare thing". On 2026-10-08 the client
 * asked for 0, objecting to "records with no IDs listed as 200 points". That
 * was implemented as a blanket zero, which also silenced the case the
 * sentinel was FOR: a community-agreed species too rare to be in the list.
 *
 * So the fallback now depends on the record, not on the branch. Keying it on
 * the branch would score the same observation 200 as verified and 0 as
 * potential, making actual exceed potential on the "X of Y" figures.
 */
describe('unknown-taxon fallback by quality grade', () => {
  const dataset = makeDataset();
  const UNKNOWN = 99999;
  const UNKNOWN_ANC = '1/99';

  it('research grade → 200, the R sentinel', () => {
    const u = scoreObservations(
      [obs({ id: 'o1', taxonId: UNKNOWN, taxonAncestry: UNKNOWN_ANC, researchGrade: true })],
      dataset
    ).perUser.get('userA')!;
    assert.equal(u.total, 200);
    assert.equal(u.kept[0].source, 'fallback');
    assert.equal(u.kept[0].points, 200);
  });

  it('NOT research grade → 0, which is what the client objected to in October', () => {
    const u = scoreObservations(
      [obs({ id: 'o1', taxonId: UNKNOWN, taxonAncestry: UNKNOWN_ANC, researchGrade: false })],
      dataset
    ).perUser.get('userA')!;
    assert.equal(u.total, 0);
    assert.equal(u.kept[0].source, 'fallback');
  });

  it('grade absent → 0, so a legacy obs doc cannot inflate itself to 200', () => {
    const u = scoreObservations(
      [obs({ id: 'o1', taxonId: UNKNOWN, taxonAncestry: UNKNOWN_ANC })],
      dataset
    ).perUser.get('userA')!;
    assert.equal(u.total, 0);
  });

  it('scores the SAME in both branches, so actual never exceeds potential', () => {
    // The invariant the "X of Y" pair on the league table depends on.
    const u = scoreObservations(
      [obs({
        id: 'o1',
        taxonId: UNKNOWN,
        taxonAncestry: UNKNOWN_ANC,
        communityTaxonId: UNKNOWN,
        communityTaxonAncestry: UNKNOWN_ANC,
        researchGrade: true,
      })],
      dataset
    ).perUser.get('userA')!;
    assert.equal(u.total, 200);
    assert.equal(u.verified, 200);
    assert.ok(u.verified <= u.total, 'verified must never exceed total');
  });

  it('a research-grade SPECIES still gets no parent walk, it gets the sentinel', () => {
    // Pholoe inornata (obs 413575190): rank species, absent from the list,
    // genus Pholoe present at 81. The walk is for fine ranks only, so this
    // resolves to 200 rather than to the genus score.
    const u = scoreObservations(
      [obs({
        id: 'o1',
        taxonId: UNKNOWN,
        taxonAncestry: `1/10/${TID.crab}`,
        taxonRank: 'species',
        researchGrade: true,
      })],
      dataset
    ).perUser.get('userA')!;
    assert.equal(u.total, 200);
    assert.equal(u.kept[0].source, 'fallback');
  });
});
