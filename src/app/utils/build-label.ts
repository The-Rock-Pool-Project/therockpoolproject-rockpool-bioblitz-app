/**
 * The build label shown to users, derived from the generated version stamp.
 *
 * Exists so somebody reporting a problem can read out which build they are
 * on. That is not a theoretical need: the service worker serves a cached
 * bundle until it updates, so a user can sit on a build for days after a
 * deploy, and on 2026-09-29 a stale staging bundle sent logins to production
 * while the server was serving the correct one.
 *
 * Pure, because the parsing has a boundary worth pinning: `scripts/
 * generate-version.js` falls back to the literal string `unknown` outside a
 * git checkout, and a release string need not contain a `+` at all.
 */

/**
 * Format the stamp as something a person can read aloud.
 *
 * `rockpool-app@0.0.1+171c528` becomes `v0.0.1 (171c528)`, and a build made
 * from an uncommitted tree becomes `v0.0.1 (171c528-dirty)`. The `-dirty`
 * suffix is deliberately NOT hidden: it means the stamp does not identify
 * what shipped, which is exactly what a person chasing a bug needs to know.
 *
 * @param release the full stamp, e.g. `rockpool-app@0.0.1+171c528`
 * @param version the package version, used when the stamp carries no build
 * @return a short label, e.g. `v0.0.1 (171c528)`
 */
export function buildLabel(release: string, version: string): string {
  const build = typeof release === 'string' && release.includes('+') ?
    release.slice(release.lastIndexOf('+') + 1).trim() :
    '';
  return build ? `v${version} (${build})` : `v${version}`;
}
