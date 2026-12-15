import type { HassEntity, HomeAssistant, Vendor } from '../../types.js';
import { connectorFromName } from './plugNames.js';

/**
 * Shared by prusuino's Swiss and Austrian integrations, which are built alike. A "favorite site" makes one status
 * sensor per charge point, `…_connector_<n>_status`, with a translated state and no attributes; EVSE ID, plugs, power
 * and address sit on the site's sensor in a `connectors` list, sorted by EVSE ID like the sensors' numbers.
 */

// Their translated states (de, en, fr, it), also what the recorder keeps.
export const SITE_STATUSES: Vendor['statuses'] = {
  FREI: 'available',
  DISPONIBLE: 'available',
  DISPONIBILE: 'available',
  BESETZT: 'occupied',
  OCCUPÉE: 'occupied',
  OCCUPATA: 'occupied',
  'AUSSER BETRIEB': 'out_of_order',
  'OUT OF SERVICE': 'out_of_order',
  'HORS SERVICE': 'out_of_order',
  'FUORI SERVIZIO': 'out_of_order',
  OUTOFSERVICE: 'out_of_order',
};

const CONNECTOR = /_connector_(\d+)_status$/;

/** Their device names carry a translated prefix: "Charging Site PZAG Hauptbahnhof" → "PZAG Hauptbahnhof". */
export const siteName = (name: string) =>
  name.replace(/^(Ladestandort|Charging Site|Site de recharge|Sito di ricarica) /, '');

/** Whether an entity is a charge point sensor of a favorite site, by its entity ID. */
export const isConnectorSensor = (entityId: string) => CONNECTOR.test(entityId);

/**
 * The point's details from its site's sensor: EVSE ID, connectors and address.
 * shortcut: found by the number in the entity ID, so a renamed entity loses its details (not its state);
 * match by EVSE ID once the integrations put it on the connector sensor.
 */
export function siteDetails(hass: HomeAssistant, entityId: string): HassEntity['attributes'] | undefined {
  const index = Number(CONNECTOR.exec(entityId)?.[1]);
  const deviceId = hass.entities?.[entityId]?.device_id;
  if (!index || !deviceId) return undefined;
  const site = Object.values(hass.entities ?? {})
    .filter((e) => e.device_id === deviceId)
    .map((e) => hass.states[e.entity_id]?.attributes)
    .find((a) => Array.isArray(a?.connectors) && 'count_total' in a);
  const connector = (site?.connectors as Record<string, unknown>[] | undefined)?.[index - 1];
  if (!site || !connector) return undefined;
  const plugs = Array.isArray(connector.plug_types) ? connector.plug_types : [];
  return {
    evse_id: connector.evse_id,
    connectors: plugs.map((name) => connectorFromName(name, connector.power_kw)),
    address: site.street,
    postal_code: site.postal_code,
    city: site.city,
    latitude: site.latitude,
    longitude: site.longitude,
  };
}
