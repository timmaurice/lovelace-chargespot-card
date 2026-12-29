import type { HassEntity, HomeAssistant, Vendor } from '../../types.js';
import { siblings } from './device.js';
import { connectorFromName } from './plugNames.js';

/**
 * Shared by prusuino's Swiss and Austrian integrations, which are built alike. A "favorite site" makes one status
 * sensor per charge point, `…_connector_<n>_status`, with a translated state; EVSE ID, plugs, power and address sit
 * on the site's sensor in a `connectors` list, sorted by EVSE ID.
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
 * The point's details from its site's sensor: EVSE ID, connectors and address. Found by the EVSE ID the point tells
 * (Swiss from 1.21.2), else by the number in its entity ID. A point keeps its number when the site grows, so that is
 * its place in the list only in versions that do not list the `number` (before Swiss 1.21.2, Austrian 1.8.0).
 * shortcut: a renamed entity that tells no EVSE ID loses its details (not its state); gone once the Austrian
 * integration puts it on the connector sensor too.
 */
export function siteDetails(hass: HomeAssistant, entityId: string): HassEntity['attributes'] | undefined {
  const own = hass.states[entityId]?.attributes.evse_id;
  const number = Number(CONNECTOR.exec(entityId)?.[1]);
  const site = siblings(hass, entityId)
    .map((e) => hass.states[e.entity_id]?.attributes)
    .find((a) => Array.isArray(a?.connectors) && 'count_total' in a);
  const list = (site?.connectors ?? []) as Record<string, unknown>[];
  const connector =
    list.find((c) => own && c.evse_id === own) ??
    list.find((c, i) => (typeof c.number === 'number' ? c.number : i + 1) === number);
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
