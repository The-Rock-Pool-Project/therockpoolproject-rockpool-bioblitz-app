import { TestBed } from '@angular/core/testing';
import { ModalController } from '@ionic/angular';
import { BadgeDetailPage } from './badge-detail.page';
import { BadgeProgress, deriveBadges } from 'src/app/models/badges';

/**
 * The badge detail modal's arithmetic.
 *
 * What is worth pinning is the tier row: it shows three states at once, and
 * the one that carries the feature is the UNEARNED one. A step nobody has
 * reached is handed to the mark as tier 0 so it renders in the existing
 * muted state — get that wrong and every tier looks earned, or none does.
 */

const badge = (key: string, values: Record<string, number>): BadgeProgress =>
  deriveBadges(values as never).find((b) => b.key === key)!;

describe('BadgeDetailPage', () => {
  let page: BadgeDetailPage;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [{ provide: ModalController, useValue: { dismiss: () => Promise.resolve(true) } }],
    });
    page = TestBed.runInInjectionContext(() => new BadgeDetailPage());
  });

  describe('steps', () => {
    it('is always three, bronze first', () => {
      page.badge = badge('species', { species: 0 });
      expect(page.steps.map((s) => s.name)).toEqual(['Bronze', 'Silver', 'Gold']);
    });

    it('marks a reached tier as held and paints it in its own colour', () => {
      // 142 species is silver (100), short of gold (250).
      page.badge = badge('species', { species: 142 });
      expect(page.steps.map((s) => s.held)).toEqual([true, true, false]);
      expect(page.steps.map((s) => s.markTier)).toEqual([1, 2, 0]);
    });

    it('hands an UNREACHED tier to the mark as 0, not as its own tier', () => {
      // The whole trick of the row. Passing 3 for an unearned gold would
      // paint it gold and tell the participant they have it.
      page.badge = badge('species', { species: 0 });
      expect(page.steps.map((s) => s.markTier)).toEqual([0, 0, 0]);
      expect(page.steps.every((s) => !s.held)).toBe(true);
    });

    it('holds every tier at gold', () => {
      page.badge = badge('species', { species: 400 });
      expect(page.steps.map((s) => s.markTier)).toEqual([1, 2, 3]);
    });

    it('groups thousands and uses the short unit where there is one', () => {
      // "10,000 points" wrapped onto two lines in a third of the box width
      // and threw that column out of line with its neighbours.
      page.badge = badge('points', { points: 0 });
      expect(page.steps.map((s) => s.requirement))
        .toEqual(['100 pts', '1,000 pts', '10,000 pts']);
    });

    it('falls back to the full unit when no short one is set', () => {
      page.badge = badge('events', { events: 0 });
      expect(page.steps.map((s) => s.requirement))
        .toEqual(['2 events', '5 events', '10 events']);
    });
  });

  describe('standing', () => {
    it('says what is left and which tier it buys', () => {
      page.badge = badge('species', { species: 12 });
      expect(page.standing).toBe('12 of 25 species. 13 more species for Bronze.');
    });

    it('uses the singular unit when one will do it', () => {
      // "1 more hub", not "1 more hubs".
      page.badge = badge('hubs', { hubs: 1 });
      expect(page.standing).toBe('1 of 2 hubs. 1 more hub for Bronze.');
    });

    it('does not dangle a target at gold', () => {
      // `next` is undefined and `remaining` 0 there, so the usual sentence
      // would read "0 more species for Gold" to someone who has finished.
      page.badge = badge('species', { species: 400 });
      expect(page.standing).toBe('You have all three tiers. 400 species.');
    });
  });
});
