/**
 * Ask iNaturalist for a larger variant of a taxon photo.
 *
 * Stored URLs are usually `square` (75px), which looks soft in a 44px circle
 * on high-density screens. `small` (240px) is sharp enough and much lighter
 * than `large`.
 *
 * Extracted from the hubs page when the hub page became a second consumer,
 * the same way decorative-circles was.
 *
 * @param {string | null} url - stored photo URL
 * @return {string | null} the small variant, or the input unchanged
 */
export function toSmallVariant(url: string | null): string | null {
  if (!url) return null;
  return url.replace(/\/(square|small|medium|large|original)\.(\w+)(?=$|\?)/i, '/small.$2');
}
