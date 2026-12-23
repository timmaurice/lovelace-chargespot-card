import type { Vendor } from '../types.js';
import { deviceOf } from './shared/device.js';
import { connectorFromName } from './shared/plugNames.js';

// The station's number in its device identifier, the port's in the entity ID (…_port_2_ccs1).
const STATION = /^public_(\d+)$/;
const PORT = /_port_(\d+)(?:_|$)/;

/**
 * ChargePoint (mbillow/ha-chargepoint, domain `chargepoint`): public stations added in its options, with a
 * ChargePoint account. Each port is a binary sensor, on while it is free; the raw status (`available`, `in_use`,
 * `maintenance_required`, `unreachable`) is in its `status` attribute. The address sits on the station's own
 * binary sensor, which the card finds through the device; there is no position.
 */
export const chargepoint: Vendor = {
  platform: 'chargepoint',
  domain: 'binary_sensor',
  isPoint: (entry) => entry.translation_key === 'public_port',
  // Off is in use, out of order or unreachable: the history knows free and occupied, not out of order.
  onOff: ['AVAILABLE', 'IN_USE'],
  statuses: { IN_USE: 'occupied', MAINTENANCE_REQUIRED: 'out_of_order' },
  status: ({ status }) => (typeof status === 'string' ? status : undefined),
  // Plug names ("J1772", "CCS1", "NACS") with the port's power; a DC port is DC whatever its plug.
  connectors: ({ connectors, max_power_kw, level }) =>
    Array.isArray(connectors) && connectors.every((c) => typeof c === 'string')
      ? connectors.map((name) => ({
          ...connectorFromName(name, max_power_kw),
          ...(level === 'DC' ? { power_type: 'DC' } : {}),
        }))
      : undefined,
  // ChargePoint has no EVSE ID: station and port number, the port's from its entity ID or, once renamed, its name
  // ("Port 2 (CCS1)").
  details: (hass, entityId) => {
    const station = deviceOf(hass, entityId)
      ?.identifiers?.find(([domain]) => domain === 'chargepoint')?.[1]
      .match(STATION)?.[1];
    const name = String(hass.states[entityId]?.attributes.friendly_name ?? '');
    const port = PORT.exec(entityId)?.[1] ?? /\bPort (\d+)\b/.exec(name)?.[1];
    return station && port ? { evse_id: `${station}*${port}` } : undefined;
  },
  // "MARKET ST GARAGE 1 (1 Market St, San Francisco)": the address shows on its own line.
  siteName: (name) => name.replace(/\s*\([^()]*,[^()]*\)$/, ''),
};
