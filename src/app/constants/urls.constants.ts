/**
 * The live app URL, used in QR codes and anything else that leaves the device.
 *
 * Hard-coded so a QR code generated on staging or localhost still points at
 * production. PROJECT_SITE_URL in share.service.ts is the marketing site.
 */
export const APP_PRODUCTION_URL = 'https://bioblitz.therockpoolproject.co.uk/';
