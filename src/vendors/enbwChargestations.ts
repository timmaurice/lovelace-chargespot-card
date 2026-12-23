import type { HomeAssistant, Vendor } from '../types.js';
import { enbw } from './enbw.js';
import { siblings } from './shared/device.js';
import { connectorFromName } from './shared/plugNames.js';

/** The station's "Open now" sensor. */
const openSensor = (hass: HomeAssistant, entityId: string) =>
  siblings(hass, entityId).find((e) => e.translation_key === 'station_open')?.entity_id;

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
  // On is occupied, out of order or closed: the history knows occupied, free and closed (from the station's sensor),
  // not out of order: that is only in the attributes, and a busy point that breaks makes no new history entry.
  onOff: ['OCCUPIED', 'AVAILABLE'],
  openSensor,
  // The operator's status, or closed while the station's "Open now" sensor says it is (its points then say on).
  status: ({ state }, hass, entityId) => {
    if (hass.states[openSensor(hass, entityId) ?? '']?.state === 'off') return 'CLOSED';
    return typeof state === 'string' ? state : undefined;
  },
  connectors: ({ plugTypeName, maxPowerInKw }) =>
    Array.isArray(plugTypeName) && Array.isArray(maxPowerInKw)
      ? plugTypeName.map((name, i) => connectorFromName(name, maxPowerInKw[i]))
      : undefined,
  // The same short addresses as ha-enbw: "Karl-Liebknecht-Str. 29, 10178 Berlin, DE".
  siteName: enbw.siteName,
  // The station's operator sensor ("Berliner Stadtwerke GmbH"); its device name is only the address.
  operator: (hass, entityId) => {
    const sensor = siblings(hass, entityId).find((e) => e.translation_key === 'operator');
    const state = sensor ? hass.states[sensor.entity_id]?.state : undefined;
    return state && state !== 'unknown' && state !== 'unavailable' ? state : undefined;
  },
  details: (hass, entityId) => {
    const tracker = siblings(hass, entityId).find((e) => e.entity_id.startsWith('device_tracker.'));
    const { latitude, longitude } = (tracker && hass.states[tracker.entity_id]?.attributes) || {};
    return { evse_id: hass.states[entityId]?.attributes.evseId, latitude, longitude };
  },
};
