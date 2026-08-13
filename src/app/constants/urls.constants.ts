/**
 * The live app, as printed on anything that leaves the device.
 *
 * Deliberately hard-coded rather than taken from `window.location.origin` or
 * environment config: a QR code shown on staging still has to send people to
 * production. A code that quietly pointed at rockpool-challenge-staging, or
 * worse at localhost, would be worse than no code at all — and the person
 * scanning it would have no way of knowing.
 *
 * Distinct from PROJECT_SITE_URL in services/share/share.service.ts, which is
 * the public marketing site (therockpoolproject.co.uk). This one is the app.
 */
export const APP_PRODUCTION_URL = 'https://bioblitz.therockpoolproject.co.uk/';
