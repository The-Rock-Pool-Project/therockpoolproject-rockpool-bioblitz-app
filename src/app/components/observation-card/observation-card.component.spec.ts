import { TestBed } from '@angular/core/testing';
import { FirebaseObservation } from 'src/app/models/firebase-observation.model';
import { RarityDatasetService } from 'src/app/services/rarity-dataset/rarity-dataset.service';
import { ShareService } from 'src/app/services/share/share.service';
import { UkScoreService } from 'src/app/services/uk-score/uk-score.service';
import { UserService } from 'src/app/services/user/user.service';
import { ObservationCardComponent } from './observation-card.component';

/**
 * The verified chip, and why it is keyed off PRESENCE rather than truth.
 *
 * `actualScore` is the sync's statement about quality grade: null means the
 * record is not research grade, a number means it is. Zero is a real score,
 * for any taxon outside the bundled rarity dataset, because fallbackUnknown
 * became 0 on 2026-10-08. A truthiness test therefore labels a research-grade
 * record "Unverified" and keeps offering a Verify button that cannot do
 * anything, which is what observation 413575190 (Pholoe inornata) did.
 *
 * The zero cases below are the whole point of the file. Every other value
 * passes either way.
 */

/** A card's worth of observation; only the scored fields matter here. */
const obs = (fields: Partial<FirebaseObservation>): FirebaseObservation => ({
  id: '413575190',
  name: 'Pholoe inornata',
  taxonId: 1468512,
  ...fields,
} as unknown as FirebaseObservation);

describe('ObservationCardComponent', () => {
  let c: ObservationCardComponent;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        { provide: UkScoreService, useValue: { getUkCount: () => 0 } },
        // Deliberately non-zero: any fall-through to the live lookup shows up
        // as 99 rather than quietly agreeing with the persisted value.
        { provide: RarityDatasetService, useValue: { pointsForTaxon: () => 99 } },
        { provide: ShareService, useValue: { canShareObservation: () => false } },
        { provide: UserService, useValue: { isOwnObservation: () => false } },
      ],
    });
    c = TestBed.runInInjectionContext(() => new ObservationCardComponent());
  });

  describe('isVerified', () => {
    it('is TRUE for a research-grade record worth zero points', () => {
      // The regression. Pholoe inornata is not in the dataset, so it scores
      // 0, and 0 is falsy.
      c.observation = obs({ actualScore: 0, score: 0 });
      expect(c.isVerified).toBe(true);
    });

    it('is true for a research-grade record with points', () => {
      c.observation = obs({ actualScore: 12, score: 12 });
      expect(c.isVerified).toBe(true);
    });

    it('is false when the record is not research grade', () => {
      c.observation = obs({ actualScore: null, score: 7 });
      expect(c.isVerified).toBe(false);
    });

    it('is false for a document written before the field existed', () => {
      c.observation = obs({ score: 7 });
      expect(c.isVerified).toBe(false);
    });

    it('is false with no observation at all', () => {
      expect(c.isVerified).toBe(false);
    });
  });

  describe('score', () => {
    it('keeps a persisted ZERO instead of re-looking it up', () => {
      // Same bug class: `persisted > 0` sent a real 0 to the live lookup.
      c.observation = obs({ actualScore: 0, score: 0 });
      expect(c.score).toBe(0);
    });

    it('prefers the persisted score so the card matches the league table', () => {
      c.observation = obs({ actualScore: 12, score: 12 });
      expect(c.score).toBe(12);
    });

    it('falls back to the live lookup for a legacy doc with no score', () => {
      c.observation = obs({ actualScore: null });
      expect(c.score).toBe(99);
    });
  });
});
