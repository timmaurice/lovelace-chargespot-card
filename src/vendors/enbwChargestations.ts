import type { Vendor } from '../types.js';
import { connectorFromName } from './shared/plugNames.js';

/**
 * EnBW Charge Stations (mKenfenheuer/enbw_chargestations, domain `enbw_chargestations`): the same EnBW data as
 * ha-enbw, one entry per station. Each charge point is a binary sensor, on while occupied, out of order or closed;
 * the operator's status is in its `state` attribute, plugs and power come as lists, the position sits on the
 * station's device tracker.
 */
export const enbwChargestations: Vendor = {
  platform: 'enbw_chargestations',
  domain: 'binary_sensor',
  isPoint: (entry) => entry.translation_key === 'charge_point',
  // On is occupied, out of order or closed: the history knows occupied and free, not out of order.
  onOff: ['OCCUPIED', 'AVAILABLE'],
  // shortcut: a closed station's points say AVAILABLE here while the integration says on; most stations are 24/7.
  status: ({ state }) => (typeof state === 'string' ? state : undefined),
  connectors: ({ plugTypeName, maxPowerInKw }) =>
    Array.isArray(plugTypeName) && Array.isArray(maxPowerInKw)
      ? plugTypeName.map((name, i) => connectorFromName(name, maxPowerInKw[i]))
      : undefined,
  // The station's operator sensor ("Berliner Stadtwerke GmbH"); its device name is only the address.
  operator: (hass, entityId) => {
    const deviceId = hass.entities?.[entityId]?.device_id;
    const sensor =
      deviceId &&
      Object.values(hass.entities ?? {}).find((e) => e.device_id === deviceId && e.translation_key === 'operator');
    const state = sensor ? hass.states[sensor.entity_id]?.state : undefined;
    return state && state !== 'unknown' && state !== 'unavailable' ? state : undefined;
  },
  details: (hass, entityId) => {
    const deviceId = hass.entities?.[entityId]?.device_id;
    const tracker =
      deviceId &&
      Object.values(hass.entities ?? {}).find(
        (e) => e.device_id === deviceId && e.entity_id.startsWith('device_tracker.'),
      );
    const { latitude, longitude } = (tracker && hass.states[tracker.entity_id]?.attributes) || {};
    return { evse_id: hass.states[entityId]?.attributes.evseId, latitude, longitude };
  },
};
