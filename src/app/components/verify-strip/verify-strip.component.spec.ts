import { VerifyStripComponent } from './verify-strip.component';

/**
 * The waiting-for-an-ID strip, story 8.4.
 *
 * Three states, and the one worth testing is `0`. It is falsy, so an
 * `*ngIf="count"` would hide "everything here has an agreed ID" while
 * looking perfectly correct in every fixture where the count happens to be
 * non-zero. The other half is `undefined`, which must render nothing at all
 * rather than claim a backlog of none.
 */

describe('VerifyStripComponent', () => {
  let c: VerifyStripComponent;

  beforeEach(() => {
    c = new VerifyStripComponent();
  });

  describe('state', () => {
    it('is hidden when the count is unknown', () => {
      expect(c.state).toBe('hidden');
    });

    it('is SETTLED at zero, not hidden', () => {
      c.count = 0;
      expect(c.state).toBe('settled');
    });

    it('is waiting above zero', () => {
      c.count = 45;
      expect(c.state).toBe('waiting');
    });
  });

  describe('copy', () => {
    it("counts a hub's records, and sends a visitor to the Identify tool", () => {
      c.count = 484;
      c.audience = 'identifier';
      expect(c.lead).toBe('records awaiting verification');
      // Only read aloud now the strip is one line, but it still has to say
      // where the link goes.
      expect(c.action).toBe('Open the Identify tool');
    });

    it('says the same sentence to a participant, and sends them to their list', () => {
      // "of your records" wrapped to two lines at 390px, and on a screen
      // where every figure is already theirs it added nothing. Whose records
      // they are is carried by the aria-label instead.
      c.count = 45;
      c.audience = 'owner';
      expect(c.lead).toBe('records awaiting verification');
      expect(c.action).toBe('See them on iNaturalist');
    });

    it('names the year when the page is filtered to one', () => {
      c.count = 100;
      c.period = '2025';
      expect(c.lead).toContain('from 2025');
      c.count = 0;
      expect(c.settledText).toContain('from 2025');
    });

    it('says record — singular — for exactly one', () => {
      c.count = 1;
      expect(c.lead).toBe('record awaiting verification');
    });

    it('has settled copy for both audiences', () => {
      c.count = 0;
      expect(c.settledText).toBe('Every record here is verified.');
      c.audience = 'owner';
      expect(c.settledText).toBe('All your records are verified.');
    });
  });
});
