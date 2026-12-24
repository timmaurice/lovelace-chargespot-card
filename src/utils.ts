import {
  Availability,
  ChargeSpotCardConfig,
  Connector,
  HassEntityRegistryDisplayEntry,
  HistoryStates,
  HassEntity,
  HomeAssistant,
  Vendor,
} from './types.js';
import { localize } from './localize';
import { VENDORS } from './vendors/index.js';
import { deviceOf, siblings } from './vendors/shared/device.js';

/** Whether an entity is one charging point of a supported integration. */
export function isPointSensor(entry?: HassEntityRegistryDisplayEntry): boolean {
  const vendor = VENDORS.find((v) => v.platform === entry?.platform);
  if (!vendor || !entry?.entity_id.startsWith(`${vendor.domain ?? 'sensor'}.`)) return false;
  return vendor.isPoint?.(entry) ?? true;
}

/**
 * A point's state with its provider's own status and the attributes it keeps elsewhere filled in;
 * undefined while it is missing.
 */
export function pointState(hass: HomeAssistant, entityId: string): HassEntity | undefined {
  const stateObj = hass.states[entityId];
  if (!stateObj) return undefined;
  const vendor = vendorOf(hass, entityId);
  const extra = vendor?.details?.(hass, entityId);
  const state = vendor?.status?.(stateObj.attributes, hass, entityId) ?? fromOnOff(vendor, stateObj.state);
  if (!extra && state === stateObj.state) return stateObj;
  return { ...stateObj, state, attributes: { ...extra, ...stateObj.attributes } };
}

const vendorOf = (hass: HomeAssistant, entityId: string) =>
  VENDORS.find((v) => v.platform === hass.entities?.[entityId]?.platform);

/** A binary sensor's on or off as the status it stands for, which differs between providers. */
const fromOnOff = (vendor: Vendor | undefined, state: string) =>
  vendor?.onOff && (state === 'on' || state === 'off') ? vendor.onOff[state === 'on' ? 0 : 1] : state;

// OCPI/OICP status names, which chargecloud and most public charging backends share.
const STATUS_MAP: Record<string, Availability> = {
  AVAILABLE: 'available',
  CHARGING: 'occupied',
  OCCUPIED: 'occupied',
  BLOCKED: 'occupied',
  RESERVED: 'occupied',
  OUTOFORDER: 'out_of_order',
  INOPERATIVE: 'out_of_order',
  // Not an OCPI status: a provider's file says it when the station is closed right now.
  CLOSED: 'closed',
  ...Object.assign({}, ...VENDORS.map((v) => v.statuses)),
};

const PLUGS: Record<string, { label: string; icon: string }> = {
  IEC_62196_T2: { label: 'Type 2', icon: 'mdi:ev-plug-type2' },
  IEC_62196_T2_COMBO: { label: 'CCS', icon: 'mdi:ev-plug-ccs2' },
  CHADEMO: { label: 'CHAdeMO', icon: 'mdi:ev-plug-chademo' },
  IEC_62196_T1: { label: 'Type 1', icon: 'mdi:ev-plug-type1' },
  IEC_62196_T1_COMBO: { label: 'CCS1', icon: 'mdi:ev-plug-ccs1' },
  TESLA: { label: 'Tesla', icon: 'mdi:ev-plug-tesla' },
  DOMESTIC_F: { label: 'Schuko', icon: 'mdi:power-socket-eu' },
  DOMESTIC_J: { label: 'Type J', icon: 'mdi:power-socket-ch' },
};

/** Plug names the card knows, for the editor's filter. */
export const PLUG_LABELS = Object.values(PLUGS).map((p) => p.label);

/** A connector's plug name, e.g. "CCS"; an unknown standard keeps its raw name. */
const plugLabel = (c: Connector) => PLUGS[c.standard ?? '']?.label ?? c.standard ?? '';

/**
 * Whether a point has one connector with one of the wanted plugs and at least the minimum power. One that tells no
 * connectors matches: Home Assistant drops the attributes of an unavailable point, and an outage must not hide it.
 */
export function pointMatches(stateObj: HassEntity, plugs: string[] = [], minPower = 0): boolean {
  if (!plugs.length && !minPower) return true;
  const connectors = connectorsOf(stateObj);
  if (!connectors.length) return true;
  return connectors.some(
    (c) => (!plugs.length || plugs.includes(plugLabel(c))) && (!minPower || Number(c.max_power) >= minPower),
  );
}

export function availability(state: string | undefined): Availability {
  // Home Assistant's own states, not the provider's: the integration has no answer to show.
  if (state === undefined || state === 'unavailable' || state === 'unknown') return 'no_data';
  return STATUS_MAP[state.toUpperCase()] ?? 'unknown';
}

/** The colour of a group of points: free when one is, occupied when one is busy, out of order when none works. */
export function groupLevel(states: (string | undefined)[]): Availability {
  const all = states.map(availability);
  return levelOf((status) => all.includes(status));
}

/** A group's level from which statuses its points have, by `groupLevel`'s rule. */
function levelOf(has: (status: Availability) => boolean): Availability {
  if (has('available')) return 'available';
  if (has('occupied')) return 'occupied';
  if (has('closed')) return 'closed';
  return has('out_of_order') ? 'out_of_order' : 'unknown';
}

/**
 * When a point took on its current availability, in ms, read from the recorder history (oldest first).
 * Unlike `last_changed` this survives a Home Assistant restart, which only adds rows with the same state or a
 * no-data gap. `atLeast` means the state is older than the history reaches, `renamed` that the provider gave it
 * another status name on the way (EnBW's OCCUPIED and BLOCKED are both occupied).
 */
export function changedSince(
  entries: { s: string; lu: number }[] | undefined,
  current: Availability,
): { since: number; atLeast: boolean; renamed: boolean } | undefined {
  let since: number | undefined;
  const names = new Set<string>();
  const found = (atLeast: boolean) => (since === undefined ? undefined : { since, atLeast, renamed: names.size > 1 });
  for (let i = (entries?.length ?? 0) - 1; i >= 0; i--) {
    const status = availability(entries![i].s);
    if (status === current) {
      since = entries![i].lu * 1000;
      names.add(entries![i].s);
    } else if (status !== 'no_data') return found(false);
  }
  return found(true);
}

/**
 * When a free point stopped being occupied, in ms: its free run in the history, or `lastChanged` when the change
 * is newer than the history. Undefined when it was not occupied before (unknown, out of order, a restart).
 */
export function freedAt(entries: { s: string; lu: number }[] | undefined, lastChanged: number): number | undefined {
  let since = lastChanged;
  for (let i = (entries?.length ?? 0) - 1; i >= 0; i--) {
    const status = availability(entries![i].s);
    if (status === 'available') since = entries![i].lu * 1000;
    else if (status !== 'no_data') return status === 'occupied' ? since : undefined;
  }
  return undefined;
}

export interface Station {
  key: string;
  name: string;
  address: string;
  /** The name is the operator's, which several sites can share. */
  byOperator?: boolean;
  /** The provider says the live data of a point here is outdated. */
  outdated?: boolean;
  /** Parking spaces, set by hand where several plugs share one: no more points count as free than cars still fit. */
  spaces?: number;
  /** The sites this one stands for (the title's count of all of them): counted one by one. */
  sites?: Station[];
  latitude?: number;
  longitude?: number;
  points: { entityId: string; stateObj?: HassEntity }[];
}

/** Drops operator tags like "[LIS-K] " and turns "City |Street" into "City · Street". */
export function cleanSiteName(name: string): string {
  return VENDORS.reduce((n, v) => v.siteName?.(n) ?? n, name).trim() || name;
}

/**
 * An operator's name without its legal form or country note: "Berliner Stadtwerke GmbH" → "Berliner Stadtwerke",
 * "GreenFlux Assets B.V. - (Niederlande)" → "GreenFlux Assets".
 */
export function operatorName(name: string | undefined): string | undefined {
  const tidy = name
    ?.replace(/\s*-\s*\([^()]*\)$/, '')
    .replace(
      /[\s,]+((GmbH|AG) & Co\.? KG|GmbH|mbH|AG|SE|KG|B\.V\.|N\.V\.|S\.A\.|S\.L\.U?\.|S\.p\.A\.|Ltd\.?|Inc\.?|LLC)$/i,
      '',
    )
    .trim();
  return tidy || undefined;
}

/**
 * A site's name where no address line follows (tiles, badges, the history dialog): an operator's name gets the
 * street, "Tesla · Grunerstr. 20", as one operator often runs several of the sites shown.
 */
export function siteTitle(station: Station): string {
  const street = cleanSiteName(station.address).split(',')[0];
  return station.byOperator && street ? `${station.name} · ${street}` : station.name;
}

/**
 * Titles for shown sites that share a name (one operator, several sites): the name with the first part of the
 * address that differs from all the others', e.g. "IONITY Deutschland · Rasthof Brohltal Ost" where both are on "Autobahn A61".
 * Sites whose name is their own are not in the map.
 */
export function distinctTitles(stations: Station[]): Map<string, string> {
  const titles = new Map<string, string>();
  const groups = new Map<string, Station[]>();
  for (const s of stations) groups.set(s.name, [...(groups.get(s.name) ?? []), s]);
  for (const [name, group] of groups) {
    if (group.length < 2) continue;
    const parts = group.map((s) =>
      cleanSiteName(s.address)
        .split(',')
        .map((part) => part.trim()),
    );
    group.forEach((s, i) => {
      const own = parts[i].find((part, k) => part && parts.every((other, j) => j === i || other[k] !== part));
      if (own) titles.set(s.key, `${name} · ${own}`);
    });
  }
  return titles;
}

/**
 * Names without the part before " · " that all of them share, such as one operator's name before each street
 * ("Berliner Stadtwerke · Alexanderplatz 1"); unchanged when there is only one, or when any differs or lacks it.
 */
export function withoutSharedPrefix<K>(names: Map<K, string>): Map<K, string> {
  const prefixes = new Set([...names.values()].map((name) => (name.includes(' · ') ? name.split(' · ')[0] : '')));
  const [prefix] = prefixes;
  if (names.size < 2 || prefixes.size !== 1 || !prefix) return names;
  return new Map([...names].map(([key, name]) => [key, name.slice(prefix.length + 3)]));
}

/** A link that opens the site in the chosen maps app, by coordinates when known, else by address. */
export function mapUrl(station: Station, provider: ChargeSpotCardConfig['map_provider'] = 'google'): string {
  const { latitude: lat, longitude: lon } = station;
  const hasPos = typeof lat === 'number' && typeof lon === 'number';
  const query = encodeURIComponent(station.address || station.name);
  if (provider === 'apple')
    return `https://maps.apple.com/?q=${encodeURIComponent(station.name)}&${hasPos ? `ll=${lat},${lon}` : `address=${query}`}`;
  if (provider === 'waze')
    return hasPos ? `https://waze.com/ul?ll=${lat},${lon}&navigate=yes` : `https://waze.com/ul?q=${query}`;
  return `https://www.google.com/maps/search/?api=1&query=${hasPos ? `${lat},${lon}` : query}`;
}

/** The sensors of every supported integration, in registry order. */
export const supportedSensors = (hass?: HomeAssistant): string[] =>
  Object.values(hass?.entities ?? {})
    .filter(isPointSensor)
    .map((entry) => entry.entity_id);

/**
 * Whether a new `hass` changes what an element shows: the states of `entityIds` or of the other entities on their
 * devices (address, opening hours, outdated data), the language, the units or the registries. Home Assistant hands
 * every card a new `hass` on any state change in the house; the rest are not worth a render.
 */
export function hassChanged(old: HomeAssistant | undefined, hass: HomeAssistant, entityIds: string[]): boolean {
  if (!old || old.language !== hass.language || old.config !== hass.config) return true;
  if (old.entities !== hass.entities || old.devices !== hass.devices) return true;
  const changed = (id: string) => old.states[id] !== hass.states[id];
  return entityIds.some((id) => changed(id) || siblings(hass, id).some((e) => changed(e.entity_id)));
}

/** Every site the supported integrations know, from all their charging point sensors, under its default name. */
export const knownSites = (hass: HomeAssistant): Station[] => groupStations(hass, supportedSensors(hass));

/** A link that starts route guidance to the site in the chosen maps app. */
export function navUrl(station: Station, provider: ChargeSpotCardConfig['map_provider'] = 'google'): string {
  const { latitude: lat, longitude: lon } = station;
  const hasPos = typeof lat === 'number' && typeof lon === 'number';
  const dest = hasPos ? `${lat},${lon}` : encodeURIComponent(station.address || station.name);
  if (provider === 'apple') return `https://maps.apple.com/?daddr=${dest}`;
  if (provider === 'waze') return `https://waze.com/ul?${hasPos ? 'll' : 'q'}=${dest}&navigate=yes`;
  return `https://www.google.com/maps/dir/?api=1&destination=${dest}`;
}

/**
 * What each point last told about its site. An outage or a restart drops the attributes, and with the address would
 * go the site's own name and parking spaces, which are keyed by it, and its open dialog.
 * shortcut: lost on a page reload, so a page opened during an outage has only the device's name; keep it in
 * localStorage if that matters.
 */
const lastSites = new Map<string, { attrs: HassEntity['attributes']; address: string; operator?: string }>();

/**
 * Groups the configured charging points by the site they stand at, keeping the configured order; points that are not
 * `wanted` are left out. Points without an address each get their own group.
 */
export function groupStations(
  hass: HomeAssistant,
  entityIds: string[],
  names: Record<string, string> = {},
  spaces: Record<string, number> = {},
  wanted: (stateObj: HassEntity) => boolean = () => true,
): Station[] {
  const stations = new Map<string, Station>();
  // EnBW keeps the address and position on the station's own entity, not on its points: look on the device.
  const deviceSite = (entityId: string) => {
    const sibling = siblings(hass, entityId).find(
      (e) => typeof hass.states[e.entity_id]?.attributes.address === 'string',
    );
    return sibling ? hass.states[sibling.entity_id].attributes : {};
  };
  const found = entityIds.flatMap((entityId) => {
    const stateObj = pointState(hass, entityId);
    if (stateObj && !wanted(stateObj)) return [];
    const own = stateObj?.attributes ?? {};
    const attrs = typeof own.address !== 'string' ? { ...deviceSite(entityId), ...own } : own;
    const street = typeof attrs.address === 'string' ? attrs.address.replace(/\s+/g, ' ').trim() : '';
    const city = [attrs.postal_code, attrs.city].filter(Boolean).join(' ');
    const address = [street, city].filter(Boolean).join(', ');
    const site = { attrs, address, operator: operatorName(vendorOf(hass, entityId)?.operator?.(hass, entityId)) };
    if (address) lastSites.set(entityId, site);
    return { entityId, stateObj, ...((!address && stateObj && lastSites.get(entityId)) || site) };
  });
  // A point without data whose whole location has none either (Public EV Chargers makes a device per location, and
  // a site can be several) still belongs with its site: the point of another location on a device of the same name.
  const deviceName = (entityId: string) => deviceOf(hass, entityId)?.name ?? '';
  const byDevice = new Map(
    found.filter((f) => f.address && deviceName(f.entityId)).map((f) => [deviceName(f.entityId), f]),
  );
  for (const { entityId, stateObj, ...point } of found) {
    // The site comes from the point itself, or from its namesake when it tells none.
    const {
      attrs,
      address,
      operator,
      entityId: source,
    } = point.address ? { ...point, entityId } : (byDevice.get(deviceName(entityId)) ?? { ...point, entityId });
    const device = deviceOf(hass, source);
    // Without an address anywhere (all of a station's entities without data, as mKenfenheuer's drop their attributes),
    // its device still holds its points together. EnBW's devices are named by the address, so own names still fit.
    const key = address || device?.name || entityId;
    if (!stations.has(key)) {
      const raw = device?.name || attrs.friendly_name || source;
      // Only the point's own provider tidies its name: another's rule can cut a real word. Without one, all try.
      const vendor = vendorOf(hass, source);
      const tidied = vendor ? vendor.siteName?.(raw).trim() || raw : cleanSiteName(raw);
      // A device name the user set in Home Assistant is taken as is; the provider's gets tidied up.
      const shown = device?.name_by_user || operator || tidied;
      // Own names are keyed by the site's address, which stays unique when two sites share a name.
      const name = names[key] ?? shown;
      const position = (v: unknown) => (typeof v === 'number' ? v : undefined);
      stations.set(key, {
        key,
        name,
        address,
        byOperator: name === operator && !device?.name_by_user,
        spaces: spaces[key] || undefined,
        latitude: position(attrs.latitude),
        longitude: position(attrs.longitude),
        points: [],
      });
    }
    const station = stations.get(key)!;
    station.points.push({ entityId, stateObj });
    if (vendorOf(hass, entityId)?.outdated?.(hass, entityId)) station.outdated = true;
  }
  // Points of a site in EVSE order (01 before 02, 2 before 10); the sites keep the configured order.
  const order = (p: Station['points'][number]) => evseId(hass, p.entityId, p.stateObj) ?? p.entityId;
  for (const station of stations.values()) {
    station.points.sort((a, b) => order(a).localeCompare(order(b), undefined, { numeric: true }));
  }
  return [...stations.values()];
}

/**
 * The charging point's EVSE ID: an `evse_id` attribute if the provider sets one, else chargecloud's device
 * identifier, where it keeps the ID. Other providers' identifiers are station IDs ("enbw_3457293"), no EVSE IDs.
 */
export function evseId(hass: HomeAssistant, entityId: string, stateObj?: HassEntity): string | undefined {
  if (typeof stateObj?.attributes.evse_id === 'string') return stateObj.attributes.evse_id;
  return deviceOf(hass, entityId)?.identifiers?.find(([domain]) => domain === 'chargecloud')?.[1];
}

/**
 * An EVSE ID split before the end that tells the point apart from the others of its site (`siblings`): its number
 * alone where that is unique, "DE*TNK*E00136*" and "02"; with its pillar where every pillar counts from 1,
 * "DE*EBW*" and "E906148*1". All points of a site end the same number of parts, so they read alike.
 */
export function splitEvseId(id: string, siblings: string[] = [id]): [string, string] {
  const parts = (evse: string) => evse.split(/(?<=[*-])/);
  const tail = (evse: string, n: number) => parts(evse).slice(-n).join('');
  const longest = Math.max(...siblings.map((evse) => parts(evse).length), parts(id).length);
  let n = 1;
  while (n < longest && new Set(siblings.map((evse) => tail(evse, n))).size < siblings.length) n++;
  const end = tail(id, n);
  return [id.slice(0, id.length - end.length), end];
}

/**
 * The point's connectors in the card's form: a provider's own form translated by its file in src/vendors,
 * else the `connectors` attribute. Empty when a provider leaves them out or sends something else.
 */
export function connectorsOf(stateObj?: HassEntity): Connector[] {
  const attributes = stateObj?.attributes ?? {};
  // A provider's own form first: one may send a `connectors` attribute that differs from the card's.
  for (const vendor of VENDORS) {
    const connectors = vendor.connectors?.(attributes);
    if (connectors) return connectors;
  }
  return Array.isArray(attributes.connectors) ? (attributes.connectors as Connector[]) : [];
}

/** When the point's status last changed according to its operator, in ms, or undefined when no provider says. */
export function reportedChange(stateObj: HassEntity): number | undefined {
  for (const vendor of VENDORS) {
    const time = Date.parse(vendor.changedAt?.(stateObj.attributes) ?? '');
    if (!Number.isNaN(time)) return time;
  }
  return undefined;
}

/** The highest power of a point's connectors in kW (chargecloud reports kW), or undefined when none is known. */
export function maxPowerKw(connectors: Connector[]): number | undefined {
  const powers = connectors.map((c) => Number(c.max_power)).filter((p) => Number.isFinite(p) && p > 0);
  return powers.length ? Math.max(...powers) : undefined;
}

/** What a point offers: its plugs, an icon for them and its power, e.g. "CCS · CHAdeMO", "150 kW DC". */
export function describePoint(
  stateObj: HassEntity,
  language: string,
  hass?: HomeAssistant,
): { label: string; icon: string; power: string } {
  const connectors = connectorsOf(stateObj);
  // A pillar can carry the same plug several times: "CCS", not "CCS · CCS · CCS".
  // In the card's fixed order: providers list the same pillar's plugs either way round.
  const rank = (label: string) => (PLUG_LABELS.indexOf(label) + PLUG_LABELS.length + 1) % (PLUG_LABELS.length + 1);
  const plugs = [...new Set(connectors.map(plugLabel).filter(Boolean))].sort((a, b) => rank(a) - rank(b));
  const standards = [...new Set(connectors.map((c) => c.standard ?? ''))];
  const icon = (standards.length === 1 && PLUGS[standards[0]]?.icon) || stateObj.attributes.icon || 'mdi:ev-station';
  const kw = maxPowerKw(connectors);
  const current = connectors.some((c) => c.power_type === 'DC') ? 'DC' : connectors.length ? 'AC' : '';
  const power = [kw ? `${new Intl.NumberFormat(language, { maximumFractionDigits: 1 }).format(kw)} kW` : '', current]
    .filter(Boolean)
    .join(' ');
  return { label: plugs.join(' · ') || ownName(stateObj, hass), icon, power };
}

/**
 * A point's name for when it tells no plug (no data right now): its own part, "Charger 2", not its device's name in
 * front of it as in the friendly name.
 */
function ownName(stateObj: HassEntity, hass?: HomeAssistant): string {
  const name = stateObj.attributes.friendly_name || stateObj.entity_id;
  const device = deviceOf(hass, stateObj.entity_id);
  const prefix = device?.name_by_user || device?.name;
  return prefix && name.startsWith(prefix) && name.length > prefix.length ? name.slice(prefix.length).trim() : name;
}

/** A site's points counted per kind (plugs and power), in the order the kinds first appear. */
export function summarizeKinds(points: Station['points'], language: string, hass?: HomeAssistant) {
  const kinds = new Map<string, ReturnType<typeof describePoint> & { free: number; total: number; states: string[] }>();
  for (const { stateObj } of points) {
    if (!stateObj) continue;
    const kind = describePoint(stateObj, language, hass);
    const key = `${kind.label}|${kind.power}`;
    if (!kinds.has(key)) kinds.set(key, { ...kind, free: 0, total: 0, states: [] });
    const entry = kinds.get(key)!;
    entry.total++;
    entry.states.push(stateObj.state);
    if (availability(stateObj.state) === 'available') entry.free++;
  }
  return [...kinds.values()].map((kind) => ({ ...kind, level: groupLevel(kind.states) }));
}

/** Latitude and longitude from an entity's attributes, as zones, persons and device trackers carry them. */
export function positionOf(stateObj?: HassEntity): { latitude: number; longitude: number } | undefined {
  const { latitude, longitude } = stateObj?.attributes ?? {};
  return typeof latitude === 'number' && typeof longitude === 'number' ? { latitude, longitude } : undefined;
}

/** A car's range in km from its sensor, miles converted; undefined while it has no number. */
export function rangeKm(stateObj?: HassEntity): number | undefined {
  const value = Number.parseFloat(stateObj?.state ?? '');
  if (!Number.isFinite(value)) return undefined;
  return stateObj?.attributes.unit_of_measurement === 'mi' ? value * 1.609344 : value;
}

/** Straight-line distance in km between two positions (haversine). */
export function distanceKm(
  a: { latitude: number; longitude: number },
  b: { latitude: number; longitude: number },
): number {
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const h =
    Math.sin(rad(b.latitude - a.latitude) / 2) ** 2 +
    Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(rad(b.longitude - a.longitude) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

/** "350 m", "4.2 km", "12 km"; miles when Home Assistant uses imperial units. */
export function formatDistance(km: number, language: string, imperial = false): string {
  const fmt = (value: number, unit: string, digits: number) =>
    new Intl.NumberFormat(language, {
      style: 'unit',
      unit,
      unitDisplay: 'short',
      maximumFractionDigits: digits,
    }).format(value);
  if (imperial) {
    const miles = km / 1.609344;
    return fmt(miles, 'mile', miles < 10 ? 1 : 0);
  }
  // Round first: 0.996 km is 1,000 m, which reads better as 1 km.
  const metres = Math.max(10, Math.round(km * 100) * 10);
  if (metres < 1000) return fmt(metres, 'meter', 0);
  return fmt(km, 'kilometer', km < 10 ? 1 : 0);
}

/**
 * Whether the provider told a point's status. A point it says nothing about (unknown, no data) does not count
 * towards a site's share of free points: Fastned, say, sends EnBW no live status at all.
 */
export const told = (status: Availability) => status !== 'unknown' && status !== 'no_data';

/** The last status a point's history told (free, occupied, out of order, closed), for one that tells none now. */
export function lastTold(entries: { s: string; lu: number }[] = []): Availability | undefined {
  for (let i = entries.length - 1; i >= 0; i--) {
    const status = availability(entries[i].s);
    if (told(status)) return status;
  }
  return undefined;
}

/**
 * "3 of 8 free" for the states of some points, or "status unknown" when none of them tells one: "0 of 21 free"
 * would read as full where the provider simply sends no live status (Fastned via EnBW).
 */
export function freeLabel(hass: HomeAssistant, states: (string | undefined)[]): string {
  const known = states.map(availability).filter(told);
  if (!known.length) return localize(hass, 'card.status_unknown');
  return localize(hass, 'card.free', { free: known.filter((a) => a === 'available').length, total: states.length });
}

/**
 * Free points and what they count out of, by a site's parking spaces where set: no more free than cars still fit,
 * out of no more spaces than plugs. The live count and the history both go by it.
 */
function bySpaces(free: number, occupied: number, total: number, spaces?: number): { free: number; total: number } {
  if (!spaces) return { free, total };
  return { free: Math.max(0, Math.min(free, spaces - occupied)), total: Math.min(total, spaces) };
}

/** A site's free points, but no more than cars still fit where its parking spaces are set (`spaces`). */
export function freeCount(station: Station): number {
  if (station.sites) return station.sites.reduce((sum, s) => sum + freeCount(s), 0);
  const all = station.points.map((p) => availability(p.stateObj?.state));
  const count = (status: Availability) => all.filter((a) => a === status).length;
  return bySpaces(count('available'), count('occupied'), all.length, station.spaces).free;
}

/** What a site's count is out of: its parking spaces where set (no more than its points), else its points. */
export const capacity = (station: Station): number =>
  station.sites
    ? station.sites.reduce((sum, s) => sum + capacity(s), 0)
    : bySpaces(0, 0, station.points.length, station.spaces).total;

/** "1 of 2 free" for a site (or all, `sites`), or "status unknown" when none of its points tells one. */
export function siteFreeLabel(hass: HomeAssistant, station: Station): string {
  if (!station.points.some((p) => told(availability(p.stateObj?.state)))) {
    return localize(hass, 'card.status_unknown');
  }
  return localize(hass, 'card.free', { free: freeCount(station), total: capacity(station) });
}

/** A site's colour: as its points' (`groupLevel`), but occupied when a free plug has no parking space left. */
export function stationLevel(station: Station): Availability {
  const level = groupLevel(station.points.map((p) => p.stateObj?.state));
  return level === 'available' && !freeCount(station) ? 'occupied' : level;
}

/**
 * A site's colour by its share of free points (as `freeShade`) while some of them work; out of order, closed or
 * without data keep their status colour: undefined.
 */
export function siteShade(station: Station): string | undefined {
  const level = stationLevel(station);
  if (level !== 'available' && level !== 'occupied') return undefined;
  const known = station.points.map((p) => availability(p.stateObj?.state)).filter(told);
  return freeShade(freeCount(station) / Math.min(known.length, capacity(station)));
}

/** The sites to show with their distance: full ones dropped and nearest first when the config asks for it. */
export function arrangeStations(
  stations: Station[],
  origin: { latitude: number; longitude: number } | undefined,
  { sort_by_distance, only_free }: Pick<ChargeSpotCardConfig, 'sort_by_distance' | 'only_free'>,
): { station: Station; distance?: number }[] {
  const shown = stations
    // A missing entity forms a group without a state; it stays, so its warning is not hidden.
    .filter((station) => !only_free || !station.points[0].stateObj || freeCount(station) > 0)
    .map((station) => {
      const { latitude, longitude } = station;
      const there = latitude !== undefined && longitude !== undefined ? { latitude, longitude } : undefined;
      return { station, distance: origin && there ? distanceKm(origin, there) : undefined };
    });
  if (sort_by_distance) shown.sort((a, b) => (a.distance ?? Infinity) - (b.distance ?? Infinity));
  return shown;
}

/**
 * A duration as compact as the history's stats need it, in the language's narrow units: days and hours from a day
 * on ("3 T 22h", "3d 22h"), else hours and minutes ("5h 13m", "45m"); "< 1 min" below a minute.
 */
export function formatClock(ms: number, language: string): string {
  const minutes = Math.max(0, Math.floor(ms / 60_000));
  if (!minutes) return formatDuration(ms, language);
  const parts: [number, string][] =
    minutes >= 1440
      ? [
          [Math.floor(minutes / 1440), 'day'],
          [Math.floor(minutes / 60) % 24, 'hour'],
        ]
      : [
          [Math.floor(minutes / 60), 'hour'],
          [minutes % 60, 'minute'],
        ];
  return parts
    .filter(([value]) => value)
    .map(([value, unit]) =>
      new Intl.NumberFormat(language, { style: 'unit', unit, unitDisplay: 'narrow' }).format(value),
    )
    .join(' ');
}

/** A duration in its two largest units, e.g. "2 Std. 5 Min.", or only the largest ("2 Std.") when `short`. */
export function formatDuration(ms: number, language: string, short = false): string {
  const fmt = (value: number, unit: string) =>
    value ? new Intl.NumberFormat(language, { style: 'unit', unit, unitDisplay: 'short' }).format(value) : '';
  const minutes = Math.max(0, Math.floor(ms / 60_000));
  const hours = Math.floor(minutes / 60);
  if (!hours) return minutes ? fmt(minutes, 'minute') : `< ${fmt(1, 'minute')}`;
  const parts =
    hours < 24
      ? [fmt(hours, 'hour'), fmt(minutes % 60, 'minute')]
      : [fmt(Math.floor(hours / 24), 'day'), fmt(hours % 24, 'hour')];
  return parts
    .filter(Boolean)
    .slice(0, short ? 1 : 2)
    .join(' ');
}

/** A stretch of a timeline; a whole site's also says how many of its points with data were free. */
export type Segment = { from: number; to: number; status: Availability; free?: number; total?: number };
type Mark = Omit<Segment, 'from' | 'to'> & { t: number };

/** Marks (oldest first) as spans from `start` to `end`; equal neighbours make one span, so it shows no seam. */
function toSpans(marks: Mark[], start: number, end: number): Segment[] {
  const segments: Segment[] = [];
  marks.forEach(({ t, ...mark }, i) => {
    const span = { ...mark, from: Math.max(t, start), to: Math.min(marks[i + 1]?.t ?? end, end) };
    if (span.to <= span.from) return;
    const last = segments[segments.length - 1];
    if (last?.status === span.status && last.free === span.free && last.total === span.total) last.to = span.to;
    else segments.push(span);
  });
  return segments;
}

/** A point's history as status spans from `start` to `end`; time before its first entry has no span. */
export function statusSegments(entries: { s: string; lu: number }[] = [], start: number, end: number): Segment[] {
  return toSpans(
    entries.map((e) => ({ t: e.lu * 1000, status: availability(e.s) })),
    start,
    end,
  );
}

/**
 * The whole site over time: its status as `groupLevel` gives it (free while one point is, occupied while all are
 * taken) and how many of the points with a told status (`told`) were free. With parking spaces (`spaces`) no more
 * count as free than cars still fitted, out of no more than the spaces, as `freeCount` does now.
 */
export function siteSegments(
  history: HistoryStates,
  entityIds: string[],
  start: number,
  end: number,
  spaces?: number,
): Segment[] {
  // Of the entries before `start` only the last one counts: the card may hold a week for a day's bars.
  const events = entityIds
    .flatMap((id) => {
      const entries = history[id] ?? [];
      const first = entries.findIndex((_, i) => !(entries[i + 1]?.lu * 1000 <= start));
      return entries.slice(Math.max(first, 0)).map((e) => ({ id, t: e.lu * 1000, s: e.s }));
    })
    .sort((a, b) => a.t - b.t);
  // Per status how many points have it now: an event moves only its own point's count, so a site's level is a
  // lookup, not a pass over all its points.
  const current = new Map<string, Availability>();
  const counts = new Map<Availability, number>();
  const n = (status: Availability) => counts.get(status) ?? 0;
  const marks: Mark[] = [];
  events.forEach((e, i) => {
    const before = current.get(e.id);
    if (before) counts.set(before, n(before) - 1);
    const now = availability(e.s);
    current.set(e.id, now);
    counts.set(now, n(now) + 1);
    if (events[i + 1]?.t === e.t) return;
    const known = current.size - n('unknown') - n('no_data');
    const { free, total } = bySpaces(n('available'), n('occupied'), known, spaces);
    const level = n('no_data') < current.size ? levelOf((status) => n(status) > 0) : 'no_data';
    // A free plug without a parking space left does not make the site free.
    marks.push({ t: e.t, status: level === 'available' && !free ? 'occupied' : level, free, total });
  });
  return toSpans(marks, start, end);
}

/** The share of free points at which the scale is yellow: above it the colour runs to green, below it to red. */
const YELLOW_AT = 0.25;

/**
 * The colour for a share of free points: green when all are free, yellow when a quarter is, red when none is.
 * Mixed in OKLCH, so the steps between stay clear instead of turning olive.
 */
export function freeShade(free: number): string {
  const percent = (x: number) => `${Math.round(x * 1000) / 10}%`;
  return free >= YELLOW_AT
    ? `color-mix(in oklch, var(--cs-occupied) ${percent((1 - free) / (1 - YELLOW_AT))}, var(--cs-available))`
    : `color-mix(in oklch, var(--cs-full) ${percent((YELLOW_AT - free) / YELLOW_AT)}, var(--cs-occupied))`;
}

/**
 * Per slot from `start` to `end`, time-weighted over the time a point told its status: how many of its points were
 * free (`free`, 0 without any) and which share of those (`share`, undefined when none told one); undefined before the
 * timeline.
 */
export function slotAverages(
  segments: Segment[],
  start: number,
  end: number,
  slots: number,
): ({ free: number; share?: number } | undefined)[] {
  const width = (end - start) / slots;
  return Array.from({ length: slots }, (_, i) => {
    const from = start + i * width;
    const to = from + width;
    let covered = 0;
    let free = 0;
    let told = 0;
    let share = 0;
    for (const s of segments) {
      const overlap = Math.min(s.to, to) - Math.max(s.from, from);
      if (overlap <= 0) continue;
      covered += overlap;
      if (!s.total) continue;
      told += overlap;
      free += s.free! * overlap;
      share += (s.free! / s.total) * overlap;
    }
    // Both over the time some point told its status: a stretch without data is no "0 free".
    return covered ? { free: told ? free / told : 0, share: told ? share / told : undefined } : undefined;
  });
}

/**
 * Per weekday (Monday first) and hour of the day, local time, from a site's timeline: the average share of its
 * points that were free, the share of the time none was, and how long it had told data (ms); undefined without. Hours
 * the site was closed count as without: it was neither full nor free then.
 */
export function weekHours(segments: Segment[]): ({ free: number; full: number; known: number } | undefined)[][] {
  const grid = () => Array.from({ length: 7 }, () => Array<number>(24).fill(0));
  const [known, free, full] = [grid(), grid(), grid()];
  for (const s of segments) {
    if (!s.total || s.status === 'closed') continue;
    for (let t = s.from; t < s.to;) {
      const d = new Date(t);
      const [day, hour] = [(d.getDay() + 6) % 7, d.getHours()];
      d.setMinutes(60, 0, 0); // the next full hour
      const next = Math.min(d.getTime(), s.to);
      known[day][hour] += next - t;
      free[day][hour] += (s.free! / s.total) * (next - t);
      if (s.status === 'occupied') full[day][hour] += next - t;
      t = next;
    }
  }
  return known.map((row, day) =>
    row.map((k, h) => (k ? { free: free[day][h] / k, full: full[day][h] / k, known: k } : undefined)),
  );
}

/** A no-data spell up to this long is a restart (Home Assistant's or the integration's), not an outage. */
const RESTART_GAP_MS = 3_600_000;

/**
 * A charging session in a point's history: `start` is missing when it was already on at the first entry or after a
 * longer spell without data, `end` while it goes on. `from` is when it was first seen: its start, or where the data
 * begins or came back. A restart's short gap does not split one; a longer one ends it where the data stopped, as
 * nobody saw how long the car stayed.
 */
export interface Session {
  from: number;
  start?: number;
  end?: number;
}

/** The point's charging sessions in its history, oldest first. */
export function sessions(entries: { s: string; lu: number }[] = []): Session[] {
  const found: Session[] = [];
  let open: Session | undefined;
  // Since when the point has had no data, while it has none.
  let gap: number | undefined;
  const lost = (until: number) => gap !== undefined && until - gap > RESTART_GAP_MS;
  entries.forEach((e, i) => {
    const t = e.lu * 1000;
    const status = availability(e.s);
    if (status === 'no_data') gap ??= t;
    if (!told(status)) return;
    const unseen = lost(t);
    if (unseen && open) open.end = gap;
    if (unseen || status !== 'occupied') {
      if (open && !unseen) open.end = t;
      open = undefined;
    }
    if (status === 'occupied' && !open) found.push((open = i && !unseen ? { from: t, start: t } : { from: t }));
    gap = undefined;
  });
  // Data that stopped for longer than a restart and has not come back ends the session too.
  if (open && lost(Date.now())) open.end = gap;
  return found;
}

/** How long the point's finished sessions with a known start lasted, in ms. */
export function occupations(entries: { s: string; lu: number }[] = []): number[] {
  return sessions(entries)
    .filter((s) => s.start !== undefined && s.end !== undefined)
    .map((s) => s.end! - s.start!);
}

/**
 * How long the point stayed free each time a car left before the next one came, in ms: free runs between two
 * occupations. A run that ends in out of order or in lost data (longer than a restart) does not count.
 */
export function refills(entries: { s: string; lu: number }[] = []): number[] {
  const found: number[] = [];
  // When the point turned free after a car, while it stays free.
  let freed: number | undefined;
  let last: Availability | undefined;
  for (const e of entries) {
    const status = availability(e.s);
    // A restart's short gap is bridged when the history is read; what remains is a real outage.
    if (status === 'occupied' && freed !== undefined) found.push(e.lu * 1000 - freed);
    if (status === 'available' && last === 'occupied') freed = e.lu * 1000;
    else if (status !== 'available') freed = undefined;
    last = status;
  }
  return found;
}

/**
 * Per hour of the day (local time), the share of the time with told data a site was full, from its timeline: all
 * days together, each by how long it has data at that hour; undefined for an hour without.
 */
export function hourlyFull(segments: Segment[]): (number | undefined)[] {
  const week = weekHours(segments);
  return Array.from({ length: 24 }, (_, h) => {
    const cells = week.map((day) => day[h]).filter((cell) => cell !== undefined);
    const known = cells.reduce((sum, cell) => sum + cell.known, 0);
    return known ? cells.reduce((sum, cell) => sum + cell.full * cell.known, 0) / known : undefined;
  });
}

/**
 * The share of the time from `start` to `end` a point was out of order, out of the time it told its status: without
 * data nobody knows, and that is mostly Home Assistant or the integration being offline, not the point.
 */
export function faultShare(entries: { s: string; lu: number }[] = [], start: number, end: number): number {
  const spans = statusSegments(entries, start, end).filter((s) => told(s.status));
  const time = (of: Segment[]) => of.reduce((sum, s) => sum + s.to - s.from, 0);
  return spans.length ? time(spans.filter((s) => s.status === 'out_of_order')) / time(spans) : 0;
}

/**
 * The best stretch to charge between 6 and 22 o'clock, as [first hour, hour after the last], from the share of the
 * time full per hour: the emptiest hour and its neighbours that are nearly as empty (within 5 points). Undefined
 * when the site was never full, or there is no daytime data.
 */
export function bestHours(fullAt: (number | undefined)[]): [number, number] | undefined {
  if (!fullAt.some((share) => share !== undefined && share > 0)) return undefined;
  const day = fullAt.map((share, h) => (h >= 6 && h < 22 ? share : undefined));
  const told = day.filter((share): share is number => share !== undefined);
  if (!told.length) return undefined;
  const low = Math.min(...told);
  const calm = (h: number) => day[h] !== undefined && day[h]! <= low + 0.05;
  let from = day.indexOf(low);
  let to = from;
  while (calm(from - 1)) from--;
  while (calm(to + 1)) to++;
  return [from, to + 1];
}

/** The median of some lengths, undefined without any. */
export function median(values: number[]): number | undefined {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length / 2;
  if (!sorted.length) return undefined;
  return Number.isInteger(mid) ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[Math.floor(mid)];
}

/** Upper bounds of the session-length groups in minutes; the last group holds everything longer. */
export const LENGTH_GROUPS = [15, 30, 60, 120, 240];

/** How many of the lengths (ms) fall into each group of `LENGTH_GROUPS`, plus one group above the last bound. */
export function lengthGroups(lengths: number[]): number[] {
  const counts = Array(LENGTH_GROUPS.length + 1).fill(0);
  for (const ms of lengths) {
    const i = LENGTH_GROUPS.findIndex((max) => ms < max * 60_000);
    counts[i === -1 ? LENGTH_GROUPS.length : i]++;
  }
  return counts;
}

/** The fewest finished occupations at a site for an estimate of how long one lasts. */
const MIN_OCCUPATIONS = 3;

/** The median of the site's finished occupations in ms, and how many it rests on; undefined with too few. */
export function typicalOccupation(
  history: HistoryStates,
  entityIds: string[],
): { median: number; count: number } | undefined {
  const lengths = entityIds.flatMap((id) => occupations(history[id]));
  if (lengths.length < MIN_OCCUPATIONS) return undefined;
  return { median: median(lengths)!, count: lengths.length };
}

/** Full hours (local time) after `start` and up to `end` whose hour is a multiple of `step`: the axis ticks. */
export function axisTicks(start: number, end: number, step: number): number[] {
  const ticks: number[] = [];
  const d = new Date(start);
  d.setMinutes(60, 0, 0);
  for (; d.getTime() <= end; d.setTime(d.getTime() + 3_600_000)) if (d.getHours() % step === 0) ticks.push(d.getTime());
  return ticks;
}

/**
 * Total and longest time occupied, and the share of the time with data it was occupied; a no-data gap (a restart)
 * does not end an occupation.
 */
export function occupiedStats(segments: Segment[]): {
  total: number;
  longest: number;
  share: number;
} {
  let total = 0;
  let longest = 0;
  let run = 0;
  let known = 0;
  for (const s of segments) {
    if (s.status !== 'no_data') known += s.to - s.from;
    if (s.status === 'occupied') {
      total += s.to - s.from;
      run += s.to - s.from;
      longest = Math.max(longest, run);
      // A restart's gap does not end an occupation; data lost for longer does, as in `sessions`.
    } else if (s.status !== 'no_data' || s.to - s.from > RESTART_GAP_MS) run = 0;
  }
  return { total, longest, share: known ? total / known : 0 };
}

/**
 * Drops no-data spells of up to an hour that sit between two known states, so a restart leaves no gap: the state
 * before it runs on until the next one. A longer spell, or one still going on, stays.
 */
export function bridgeRestarts(entries: { s: string; lu: number }[]): { s: string; lu: number }[] {
  return entries.filter((e, i) => {
    if (i === 0 || availability(e.s) !== 'no_data') return true;
    let first = i;
    while (first > 0 && availability(entries[first - 1].s) === 'no_data') first--;
    let next = i + 1;
    while (next < entries.length && availability(entries[next].s) === 'no_data') next++;
    return first === 0 || next === entries.length || (entries[next].lu - entries[first].lu) * 1000 > RESTART_GAP_MS;
  });
}

/**
 * A point's occupied stretches as closed while its station was: `open` is the history of its "open now" sensor. The
 * integration writes that sensor and the points in one go, a fraction of a millisecond apart: a status that lasts
 * less than a second is that gap, not a car.
 */
function withClosedHours(entries: { s: string; lu: number }[], open: { s: string; lu: number }[]) {
  const result: { s: string; lu: number }[] = [];
  let own: string | undefined;
  let closed = false;
  const rows = [...open.map((e) => ({ ...e, station: true })), ...entries.map((e) => ({ ...e, station: false }))];
  for (const { s, lu, station } of rows.sort((a, b) => a.lu - b.lu)) {
    if (station) closed = s === 'off';
    else own = s;
    if (own === undefined) continue;
    if (result.length && lu - result[result.length - 1].lu < 1) result.pop();
    const status = closed && availability(own) === 'occupied' ? 'CLOSED' : own;
    if (result[result.length - 1]?.s !== status) result.push({ s: status, lu });
  }
  return result;
}

/** A point's current state as a history entry: on/off mapped per provider, closed hours told apart. */
function currentEntry(hass: HomeAssistant, id: string): { s: string; lu: number } | undefined {
  const stateObj = hass.states[id];
  if (!stateObj) return undefined;
  const vendor = vendorOf(hass, id);
  const own = fromOnOff(vendor, stateObj.state);
  const closed = hass.states[vendor?.openSensor?.(hass, id) ?? '']?.state === 'off';
  return {
    s: closed && availability(own) === 'occupied' ? 'CLOSED' : own,
    lu: Date.parse(stateObj.last_changed) / 1000,
  };
}

/**
 * The history with the points' current states added where they changed after its last entry, in the form
 * `queryHistory` gives; the same object when nothing changed. Undefined when a point changed but shows the status of
 * its last entry again (a car swap in between): only a new fetch has the change.
 */
export function appendChanges(
  hass: HomeAssistant,
  history: HistoryStates,
  entityIds: string[],
): HistoryStates | undefined {
  let next = history;
  for (const id of entityIds) {
    const now = currentEntry(hass, id);
    if (!now) continue;
    const entries = history[id] ?? [];
    const last = entries[entries.length - 1];
    if (last && now.lu <= last.lu) continue;
    if (now.s === last?.s) return undefined;
    if (next === history) next = { ...history };
    next[id] = [...entries, now];
  }
  return next;
}

/**
 * Home Assistant's history API, without attributes: only the states are needed. Restart gaps are bridged, and the
 * hours a station was closed told apart from occupied where it has a sensor for them.
 */
export async function queryHistory(hass: HomeAssistant, entityIds: string[], periodMs: number): Promise<HistoryStates> {
  const openSensors = new Map(entityIds.map((id) => [id, vendorOf(hass, id)?.openSensor?.(hass, id)]));
  const history = await hass.callWS<HistoryStates>({
    type: 'history/history_during_period',
    start_time: new Date(Date.now() - periodMs).toISOString(),
    entity_ids: [...new Set([...entityIds, ...openSensors.values()])].filter((id) => id !== undefined),
    minimal_response: true,
    no_attributes: true,
  });
  const points: HistoryStates = {};
  for (const entityId of entityIds) {
    if (!history[entityId]) continue;
    const vendor = vendorOf(hass, entityId);
    const entries = history[entityId].map((entry) => ({ ...entry, s: fromOnOff(vendor, entry.s) }));
    const open = history[openSensors.get(entityId) ?? ''] ?? [];
    points[entityId] = bridgeRestarts(open.some((e) => e.s === 'off') ? withClosedHours(entries, open) : entries);
    // A restart gives a point a new change time, often without a recorder entry. Added here, or `appendChanges` would
    // take it for a car swap and ask for the whole history again on every change.
    const now = currentEntry(hass, entityId);
    const last = points[entityId][points[entityId].length - 1];
    if (now && now.s === last?.s && now.lu > last.lu) points[entityId].push(now);
  }
  return points;
}
