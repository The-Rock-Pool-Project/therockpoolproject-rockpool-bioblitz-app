import { BadgeMarkComponent } from './badge-mark.component';
import { BADGES, GLYPHS, TIER_NAMES } from 'src/app/models/badges';

/**
 * The badge mark, per the badge-cards handoff (variant 2a).
 *
 * Colour shows TIER, not category. The tests that earn their keep are the
 * two about tier 0: an unearned badge draws no arc however close it is (a
 * deliberate reading of the handoff, not an accident of following it), and
 * its disc is a wash rather than a tier colour — the boundary the whole
 * palette turns on, and the one a `tier > 0` typo would cross silently.
 */

describe('BadgeMarkComponent', () => {
  let c: BadgeMarkComponent;

  beforeEach(() => {
    c = new BadgeMarkComponent();
  });

  describe('the disc', () => {
    it('takes the tier colour, one per tier', () => {
      const fills = [1, 2, 3].map((tier) => {
        c.tier = tier;
        return c.discFill;
      });
      // The client's medal colours (2026-10-06). These must stay in step
      // with --rockpool-tier-* in theme/variables.scss and with the tier
      // pill in me.page.scss, which sits a few pixels below the disc and
      // names the same tier.
      expect(fills).toEqual([
        jasmine.stringContaining('#f79824'),
        jasmine.stringContaining('#bebebe'),
        jasmine.stringContaining('#ffd700'),
      ]);
    });

    it('is the same for two badges at the same tier — colour is not category', () => {
      c.tier = 2;
      const first = c.discFill;
      // Nothing else on the component can change it: the badge key is not an
      // input any more, which is the point.
      c.tier = 2;
      expect(c.discFill).toBe(first);
    });

    it('is a MUTED WASH before the first tier, not a colour', () => {
      c.tier = 0;
      expect(c.discFill).toBe('rgba(255, 255, 255, 0.12)');
      expect(c.earned).toBe(false);
    });

    it('inks midnight when earned and the pale tint when not', () => {
      c.tier = 1;
      expect(c.ink).toContain('#191d2d');
      c.tier = 0;
      expect(c.ink).toContain('#d1f4ff');
    });

    it('falls back to a visible disc for a tier above the ladder', () => {
      // deriveBadges cannot produce this, but a fourth threshold one day
      // could, and an unset fill paints black.
      c.tier = 9;
      expect(c.discFill).toContain('#f79824');
    });
  });

  describe('the progress ring', () => {
    it('is ABSENT before the first tier, however close it is', () => {
      c.tier = 0;
      c.progress = 0.75;
      expect(c.showProgress).toBe(false);
    });

    it('is hidden at zero, where a round cap leaves a stray dot', () => {
      c.tier = 1;
      c.progress = 0;
      expect(c.showProgress).toBe(false);
    });

    it('is shown once a tier is held and there is progress', () => {
      c.tier = 1;
      c.progress = 0.01;
      expect(c.showProgress).toBe(true);
    });

    it('takes the disc colour', () => {
      c.tier = 3;
      expect(c.ringColour).toBe(c.discFill);
    });

    it('fills the circumference in proportion', () => {
      const circumference = 2 * Math.PI * 33;
      c.progress = 0.5;
      expect(parseFloat(c.dashArray.split(' ')[0])).toBeCloseTo(circumference / 2, 5);
    });

    it('CLAMPS above 1 rather than overdrawing the ring', () => {
      // prog is value/next, and a threshold can be passed before the rebuild
      // that awards the tier has run.
      const circumference = 2 * Math.PI * 33;
      c.progress = 3;
      expect(parseFloat(c.dashArray.split(' ')[0])).toBeCloseTo(circumference, 5);
    });
  });

  it('has a tier colour for every tier a badge can reach', () => {
    // TIER_NAMES is the ladder; a fourth tier added there without a colour
    // here would paint every badge at that tier bronze.
    const tiers = TIER_NAMES.map((_, i) => i).filter((i) => i > 0);
    const fills = tiers.map((t) => {
      c.tier = t;
      return c.discFill;
    });
    expect(new Set(fills).size).toBe(tiers.length);
  });

  it('has a glyph for every badge that exists', () => {
    expect(BADGES.filter((b) => !b.glyph).map((b) => b.key)).toEqual([]);
  });

  it('draws every glyph on the 24-unit box the mark centres', () => {
    // The mark applies translate(36 36) scale(26/24) translate(-12 -12),
    // which only centres a path whose own box is 0..24. The glyphs this
    // replaced were drawn around (0,0) and sat up and left of the disc.
    //
    // Only the ABSOLUTE moves are checked: the rest of a Heroicons path is
    // relative, so `-9` inside one is a displacement, not a position.
    const moves: { name: string; axis: string; at: number }[] = [];
    for (const [name, d] of Object.entries(GLYPHS)) {
      const re = /M\s*(-?[\d.]+)[\s,]+(-?[\d.]+)/g;
      let m: RegExpExecArray | null;
      while ((m = re.exec(d)) !== null) {
        moves.push({ name, axis: 'x', at: parseFloat(m[1]) });
        moves.push({ name, axis: 'y', at: parseFloat(m[2]) });
      }
    }

    expect(moves.length).toBeGreaterThan(0);
    expect(moves.filter((p) => p.at < 0 || p.at > 24)).toEqual([]);
  });
});
