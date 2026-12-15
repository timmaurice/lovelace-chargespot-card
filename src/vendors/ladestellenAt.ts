import type { Vendor } from '../types.js';
import { SITE_STATUSES, isConnectorSensor, siteDetails, siteName } from './shared/favoriteSites.js';

/**
 * Austrian Charging Stations (prusuino/ha_austrian_charging_stations, domain `ladestellen_at`): live data from
 * E-Control's ladestellen.at, with a personal API key. Built like the Swiss one, but its sensors have no
 * translation keys, so the charge point sensors are told apart by their entity IDs. Beta: not tried live yet.
 */
export const ladestellenAt: Vendor = {
  platform: 'ladestellen_at',
  isPoint: (entry) => isConnectorSensor(entry.entity_id),
  statuses: SITE_STATUSES,
  details: siteDetails,
  siteName,
};
