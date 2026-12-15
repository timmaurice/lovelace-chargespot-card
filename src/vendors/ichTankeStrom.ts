import type { Vendor } from '../types.js';
import { SITE_STATUSES, siteDetails, siteName } from './shared/favoriteSites.js';

/**
 * Swiss Charging Stations (prusuino/ha_swiss_charging_stations, domain `ich_tanke_strom`): live data from
 * ich-tanke-strom.ch, no key needed. Only its "favorite site" entries have one sensor per charge point.
 */
export const ichTankeStrom: Vendor = {
  platform: 'ich_tanke_strom',
  isPoint: (entry) => entry.translation_key === 'connector_status',
  statuses: SITE_STATUSES,
  details: siteDetails,
  siteName,
};
