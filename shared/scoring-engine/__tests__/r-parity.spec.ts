import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';

import fixture from './fixtures/r-parity.json';
import {
  loadDatasetFromFile,
  RawObservation,
  scoreObservations,
} from '../src';

// Expected values hand-computed by tracing league tab module.R:147-162:
//   player_nodes <- unique(unlist(strsplit(player_dat$taxon_ancestry, "/")))
//   player_dat_leaf <- subset(player_dat, !taxon_id %in% player_nodes)
//   player_score <- sum(subset(player_dat_leaf, !duplicated(taxon_id))$Score2.1, na.rm = TRUE)
// See fixture comments for per-obs traces.
describe('R-parity fixture — full-engine integration against hand-computed expected', () => {
  const dataset = loadDatasetFromFile(fixture.dataset);
  const observations: RawObservation[] = fixture.observations as RawObservation[];
  const result = scoreObservations(observations, dataset);

  for (const [userId, expected] of Object.entries(fixture.expected.perUser)) {
    it(`perUser[${userId}].total/verified/kept counts`, () => {
      const br = result.perUser.get(userId);
      assert.ok(br, `missing perUser entry for ${userId}`);
      assert.equal(br!.total, expected.total, 'total');
      assert.equal(br!.verified, expected.verified, 'verified');
      assert.equal(br!.kept.length, expected.keptCount, 'kept count');
      assert.equal(
        br!.keptVerified.length,
        expected.keptVerifiedCount,
        'kept verified count'
      );
    });
  }

  for (const [teamId, expected] of Object.entries(fixture.expected.perTeam)) {
    it(`perTeam[${teamId}].total/verified/kept counts`, () => {
      const br = result.perTeam.get(teamId);
      assert.ok(br, `missing perTeam entry for ${teamId}`);
      assert.equal(br!.total, expected.total, 'total');
      assert.equal(br!.verified, expected.verified, 'verified');
      assert.equal(br!.kept.length, expected.keptCount, 'kept count');
      assert.equal(
        br!.keptVerified.length,
        expected.keptVerifiedCount,
        'kept verified count'
      );
    });
  }

  it('datasetVersion propagates to result', () => {
    assert.equal(result.datasetVersion, 'r-parity-v1');
  });
});
