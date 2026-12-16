import type { Vendor } from '../types.js';

/**
 * chargecloud (functionpointer/home-assistant-chargecloud-integration): one sensor per EVSE, the OCPI status
 * as state and the card's own `connectors` form, so only the site names need tidying.
 */
/**
 * A roaming partner's site as named "operator - city - site (provider number)" keeps only the site:
 * "Stadtwerke Berlin AG - Berlin - Alexanderplatz 3 ggü. (98)" → "Alexanderplatz 3 ggü.". A long name comes cut
 * off, number and all ("… Ecke Alexanderstr (98"). Without the number the name stays as it is.
 */
function roaming(name: string): string {
  const match = name.match(/^(.+?)\s*\(\d+\)?$/);
  if (!match) return name;
  const parts = match[1].split(' - ');
  return parts.length >= 3 ? parts.slice(2).join(' - ') : match[1];
}

export const chargecloud: Vendor = {
  platform: 'chargecloud',
  // "[LIS-K] Auerstraße 23" → "Auerstraße 23", "Breda |Backer en Ruebweg 2" → "Breda · Backer en Ruebweg 2".
  siteName: (name) => roaming(name.replace(/^\[[^\]]*\]\s*/, '').replace(/\s*\|\s*/g, ' · ')),
};
