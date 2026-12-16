import type { Connector, Vendor } from '../types.js';
import { siblings } from './shared/device.js';

/**
 * Public EV Chargers (MartinKist/ha-public-ev-chargers): German AFIR live data from MobiData BW's OCPDB,
 * Tesla Superchargers included. One device per location, one status sensor per point besides counts and
 * diagnostics; address and position sit on the location's sensors, which the card finds through the device.
 */
export const publicEvChargers: Vendor = {
  platform: 'public_ev_chargers',
  isPoint: (entry) => entry.translation_key === 'charge_point',
  // Its states are lower case (`charging`, `out_of_order`); only the last differs from OCPI's spelling.
  statuses: { OUT_OF_ORDER: 'out_of_order' },
  // Connectors in OCPI form, but with the power as `max_power_kw`.
  connectors: ({ connectors }) =>
    Array.isArray(connectors) && connectors.some((c) => c && typeof c === 'object' && 'max_power_kw' in c)
      ? connectors.map((c): Connector => ({ ...c, max_power: c.max_power_kw ?? undefined }))
      : undefined,
  // The operator is the device's manufacturer ("Tesla, Inc."); the device name is only the address.
  operator: (hass, entityId) => hass.devices?.[hass.entities?.[entityId]?.device_id ?? '']?.manufacturer,
  // Its location's "Realtime data outdated" sensor: the source sent no fresh status for a while.
  outdated: (hass, entityId) =>
    siblings(hass, entityId).some(
      (e) => e.translation_key === 'realtime_data_outdated' && hass.states[e.entity_id]?.state === 'on',
    ),
  // No `changedAt`: its `status_last_updated` lies minutes to hours before the change Home Assistant sees (25 min
  // to 2 h at Tesla on 2026-12-16), so "occupied for" and "just freed" go by the recorder, like the history dialog.
};
