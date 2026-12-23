import type { Vendor } from '../types.js';
import { manufacturer } from './shared/device.js';
import { connectorFromName } from './shared/plugNames.js';

/**
 * EnBW (kegelmeier/ha-enbw): one entry per station, with one status sensor per point besides counts and power.
 * Address and position sit on the station's binary sensor, which the card finds through the device.
 */
export const enbw: Vendor = {
  platform: 'enbw',
  isPoint: (entry) => entry.translation_key === 'charge_point_status',
  statuses: { OUT_OF_SERVICE: 'out_of_order' },
  // Plug names ("Typ 2", "CCS (Typ 2)") with the point's power.
  connectors: ({ plug_types, max_power_kw }) =>
    Array.isArray(plug_types) ? plug_types.map((name) => connectorFromName(name, max_power_kw)) : undefined,
  // The operator's own change time, which reaches back before Home Assistant saw the point.
  changedAt: ({ status_changed_at }) => (typeof status_changed_at === 'string' ? status_changed_at : undefined),
  // "Q-Park Germany"
  operator: manufacturer,
  // "Alexanderstr. 4, 10178 Berlin, DE" → "Alexanderstr. 4, 10178 Berlin".
  siteName: (name) => name.replace(/,\s*[A-Z]{2}$/, ''),
};
