import { buildLabel } from './build-label';

describe('buildLabel', () => {
  it('reads out as version and build', () => {
    expect(buildLabel('rockpool-app@0.0.1+171c528', '0.0.1')).toBe('v0.0.1 (171c528)');
  });

  it('KEEPS the dirty suffix rather than tidying it away', () => {
    // The suffix means the stamp does not identify what shipped. Hiding it
    // would restore exactly the blind spot the stamp was changed to remove.
    expect(buildLabel('rockpool-app@0.0.1+171c528-dirty', '0.0.1'))
      .toBe('v0.0.1 (171c528-dirty)');
  });

  it('shows `unknown` honestly when the build was made outside a git checkout', () => {
    // generate-version.js falls back to this literal, and saying so is more
    // use to somebody chasing a bug than quietly dropping it.
    expect(buildLabel('rockpool-app@0.0.1+unknown', '0.0.1')).toBe('v0.0.1 (unknown)');
  });

  it('falls back to the version alone when the stamp carries no build', () => {
    expect(buildLabel('rockpool-app@0.0.1', '0.0.1')).toBe('v0.0.1');
    expect(buildLabel('', '0.0.1')).toBe('v0.0.1');
  });

  it('survives a malformed stamp instead of rendering undefined', () => {
    expect(buildLabel('rockpool-app@0.0.1+', '0.0.1')).toBe('v0.0.1');
    expect(buildLabel(undefined as unknown as string, '0.0.1')).toBe('v0.0.1');
  });

  it('takes the LAST plus, since a tag description can contain one', () => {
    expect(buildLabel('rockpool-app@0.0.1+build+171c528', '0.0.1'))
      .toBe('v0.0.1 (171c528)');
  });
});
