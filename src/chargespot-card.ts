import { LitElement, TemplateResult, html, svg, css, nothing, unsafeCSS } from 'lit';
import { property, state } from 'lit/decorators.js';
import {
  ChargeSpotCardConfig,
  Connector,
  HistoryStates,
  HassEntity,
  HomeAssistant,
  LovelaceCard,
  LovelaceCardEditor,
  LovelaceGridOptions,
} from './types.js';
import { localize } from './localize';
import styles from './styles/card.styles.scss';
import historyStyles from './styles/history.styles.scss';
// The bundle's entry is this file, so the badge comes along with it.
import './chargespot-badge';

export interface LovelaceHelpers {
  createCardElement(config: { type: string; [key: string]: unknown }): LovelaceCard;
}

type LovelaceCardConstructor = new () => LovelaceCard;

const ELEMENT_NAME = 'chargespot-card';
const EDITOR_ELEMENT_NAME = `${ELEMENT_NAME}-editor`;

/** Integrations whose charging point sensors the card knows. */
export const SUPPORTED_PLATFORMS: readonly string[] = ['chargecloud'];

export type Availability = 'available' | 'occupied' | 'out_of_order' | 'unknown' | 'no_data';

// OCPI/OICP status names, which chargecloud and most public charging backends share.
const STATUS_MAP: Record<string, Availability> = {
  AVAILABLE: 'available',
  CHARGING: 'occupied',
  OCCUPIED: 'occupied',
  BLOCKED: 'occupied',
  RESERVED: 'occupied',
  OUTOFORDER: 'out_of_order',
  INOPERATIVE: 'out_of_order',
};

const DEFAULT_TREND_HOURS = 24;
const TREND_SLOTS = 24;
const TREND_REFRESH_MS = 5 * 60_000;

const PLUGS: Record<string, { label: string; icon: string }> = {
  IEC_62196_T2: { label: 'Type 2', icon: 'mdi:ev-plug-type2' },
  IEC_62196_T2_COMBO: { label: 'CCS', icon: 'mdi:ev-plug-ccs2' },
  CHADEMO: { label: 'CHAdeMO', icon: 'mdi:ev-plug-chademo' },
  TESLA: { label: 'Tesla', icon: 'mdi:ev-plug-tesla' },
  DOMESTIC_F: { label: 'Schuko', icon: 'mdi:power-socket-eu' },
};

/** Plug names the card knows, for the editor's filter. */
export const PLUG_LABELS = Object.values(PLUGS).map((p) => p.label);

/** A connector's plug name, e.g. "CCS"; an unknown standard keeps its raw name. */
const plugLabel = (c: Connector) => PLUGS[c.standard ?? '']?.label ?? c.standard ?? '';

/** Whether a point has one connector with one of the wanted plugs and at least the minimum power. */
export function pointMatches(stateObj: HassEntity, plugs: string[] = [], minPower = 0): boolean {
  if (!plugs.length && !minPower) return true;
  return connectorsOf(stateObj).some(
    (c) => (!plugs.length || plugs.includes(plugLabel(c))) && (!minPower || Number(c.max_power) >= minPower),
  );
}

export function availability(state: string | undefined): Availability {
  // Home Assistant's own states, not the provider's: the integration has no answer to show.
  if (state === undefined || state === 'unavailable' || state === 'unknown') return 'no_data';
  return STATUS_MAP[state.toUpperCase()] ?? 'unknown';
}

/**
 * When a point took on its current availability, in ms, read from the recorder history (oldest first).
 * Unlike `last_changed` this survives a Home Assistant restart, which only adds rows with the same state or a
 * no-data gap. `atLeast` means the state is older than the history reaches.
 */
export function changedSince(
  entries: { s: string; lu: number }[] | undefined,
  current: Availability,
): { since: number; atLeast: boolean } | undefined {
  let since: number | undefined;
  for (let i = (entries?.length ?? 0) - 1; i >= 0; i--) {
    const status = availability(entries![i].s);
    if (status === current) since = entries![i].lu * 1000;
    else if (status !== 'no_data') return since === undefined ? undefined : { since, atLeast: false };
  }
  return since === undefined ? undefined : { since, atLeast: true };
}

export interface Station {
  key: string;
  name: string;
  address: string;
  latitude?: number;
  longitude?: number;
  points: { entityId: string; stateObj?: HassEntity }[];
}

/** Drops operator tags like "[LIS-K] " and turns "City |Street" into "City · Street". */
export function cleanSiteName(name: string): string {
  return (
    name
      .replace(/^\[[^\]]*\]\s*/, '')
      .replace(/\s*\|\s*/g, ' · ')
      .trim() || name
  );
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
    .filter((entry) => SUPPORTED_PLATFORMS.includes(entry.platform ?? '') && entry.entity_id.startsWith('sensor.'))
    .map((entry) => entry.entity_id);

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
 * Groups the configured charging points by the site they stand at, keeping the configured order.
 * Points without an address each get their own group.
 */
export function groupStations(hass: HomeAssistant, entityIds: string[], names: Record<string, string> = {}): Station[] {
  const stations = new Map<string, Station>();
  for (const entityId of entityIds) {
    const stateObj = hass.states[entityId];
    const attrs = stateObj?.attributes ?? {};
    const street = typeof attrs.address === 'string' ? attrs.address.replace(/\s+/g, ' ').trim() : '';
    const city = [attrs.postal_code, attrs.city].filter(Boolean).join(' ');
    const address = [street, city].filter(Boolean).join(', ');
    const key = address || entityId;
    if (!stations.has(key)) {
      const device = hass.devices?.[hass.entities?.[entityId]?.device_id ?? ''];
      const raw = device?.name || attrs.friendly_name || entityId;
      // A device name the user set in Home Assistant is taken as is; the provider's gets tidied up.
      const shown = device?.name_by_user || cleanSiteName(raw);
      // Own names are keyed by the site's address, which stays unique when two sites share a name.
      const name = names[key] ?? shown;
      const position = (v: unknown) => (typeof v === 'number' ? v : undefined);
      stations.set(key, {
        key,
        name,
        address,
        latitude: position(attrs.latitude),
        longitude: position(attrs.longitude),
        points: [],
      });
    }
    stations.get(key)!.points.push({ entityId, stateObj });
  }
  // Points of a site in EVSE order (01 before 02, 2 before 10); the sites keep the configured order.
  const order = (p: Station['points'][number]) => evseId(hass, p.entityId, p.stateObj) ?? p.entityId;
  for (const station of stations.values()) {
    station.points.sort((a, b) => order(a).localeCompare(order(b), undefined, { numeric: true }));
  }
  return [...stations.values()];
}

/**
 * The charging point's EVSE ID: an `evse_id` attribute if the provider sets one, else the device
 * identifier of a supported integration (chargecloud keeps it only there).
 */
export function evseId(hass: HomeAssistant, entityId: string, stateObj?: HassEntity): string | undefined {
  if (typeof stateObj?.attributes.evse_id === 'string') return stateObj.attributes.evse_id;
  const device = hass.devices?.[hass.entities?.[entityId]?.device_id ?? ''];
  return device?.identifiers?.find(([domain]) => SUPPORTED_PLATFORMS.includes(domain))?.[1];
}

/** An EVSE ID split before its last part, the point's number on site: "DE*TNK*E00136*" and "02". */
export function splitEvseId(id: string): [string, string] {
  const cut = Math.max(id.lastIndexOf('*'), id.lastIndexOf('-')) + 1;
  return [id.slice(0, cut), id.slice(cut)];
}

/** The connectors attribute, or an empty list when a provider leaves it out or sends something else. */
export function connectorsOf(stateObj?: HassEntity): Connector[] {
  const connectors = stateObj?.attributes.connectors;
  return Array.isArray(connectors) ? (connectors as Connector[]) : [];
}

/** The highest power of a point's connectors in kW (chargecloud reports kW), or undefined when none is known. */
export function maxPowerKw(connectors: Connector[]): number | undefined {
  const powers = connectors.map((c) => Number(c.max_power)).filter((p) => Number.isFinite(p) && p > 0);
  return powers.length ? Math.max(...powers) : undefined;
}

/** What a point offers: its plugs, an icon for them and its power, e.g. "CCS · CHAdeMO", "150 kW DC". */
export function describePoint(stateObj: HassEntity, language: string): { label: string; icon: string; power: string } {
  const connectors = connectorsOf(stateObj);
  const plugs = connectors.map(plugLabel).filter(Boolean);
  const icon =
    (connectors.length === 1 && PLUGS[connectors[0].standard ?? '']?.icon) ||
    stateObj.attributes.icon ||
    'mdi:ev-station';
  const kw = maxPowerKw(connectors);
  const current = connectors.some((c) => c.power_type === 'DC') ? 'DC' : connectors.length ? 'AC' : '';
  const power = [kw ? `${new Intl.NumberFormat(language, { maximumFractionDigits: 1 }).format(kw)} kW` : '', current]
    .filter(Boolean)
    .join(' ');
  return { label: plugs.join(' · ') || stateObj.attributes.friendly_name || stateObj.entity_id, icon, power };
}

/** A site's points counted per kind (plugs and power), in the order the kinds first appear. */
export function summarizeKinds(points: Station['points'], language: string) {
  const kinds = new Map<string, ReturnType<typeof describePoint> & { free: number; total: number }>();
  for (const { stateObj } of points) {
    if (!stateObj) continue;
    const kind = describePoint(stateObj, language);
    const key = `${kind.label}|${kind.power}`;
    if (!kinds.has(key)) kinds.set(key, { ...kind, free: 0, total: 0 });
    const entry = kinds.get(key)!;
    entry.total++;
    if (availability(stateObj.state) === 'available') entry.free++;
  }
  return [...kinds.values()];
}

/** Latitude and longitude from an entity's attributes, as zones, persons and device trackers carry them. */
export function positionOf(stateObj?: HassEntity): { latitude: number; longitude: number } | undefined {
  const { latitude, longitude } = stateObj?.attributes ?? {};
  return typeof latitude === 'number' && typeof longitude === 'number' ? { latitude, longitude } : undefined;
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

/** How long a live status change stays highlighted. */
const CHANGE_MS = 2000;

export const freeCount = (station: Station) =>
  station.points.filter((p) => availability(p.stateObj?.state) === 'available').length;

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

/** A duration in its two largest units, e.g. "2 Std. 5 Min.", for the time a point has kept its status. */
export function formatDuration(ms: number, language: string): string {
  const fmt = (value: number, unit: string) =>
    value ? new Intl.NumberFormat(language, { style: 'unit', unit, unitDisplay: 'short' }).format(value) : '';
  const minutes = Math.max(0, Math.floor(ms / 60_000));
  const hours = Math.floor(minutes / 60);
  if (!hours) return minutes ? fmt(minutes, 'minute') : `< ${fmt(1, 'minute')}`;
  if (hours < 24) return [fmt(hours, 'hour'), fmt(minutes % 60, 'minute')].filter(Boolean).join(' ');
  return [fmt(Math.floor(hours / 24), 'day'), fmt(hours % 24, 'hour')].filter(Boolean).join(' ');
}

/**
 * How many of the given points were free over time, as [time ms, count] steps from `start`, ending at `end`.
 * Every point's first history entry is its state at `start`, so the count is complete from there on.
 */
export function freeTimeline(
  history: HistoryStates,
  entityIds: string[],
  start: number,
  end: number,
): [number, number][] {
  const events = entityIds
    .flatMap((id) =>
      (history[id] ?? []).map((e) => ({
        id,
        t: Math.max(e.lu * 1000, start),
        free: availability(e.s) === 'available',
      })),
    )
    .sort((a, b) => a.t - b.t);
  const free = new Map<string, boolean>();
  const steps: [number, number][] = [];
  for (const { id, t, free: isFree } of events) {
    free.set(id, isFree);
    const count = [...free.values()].filter(Boolean).length;
    if (steps.length && steps[steps.length - 1][0] === t) steps[steps.length - 1][1] = count;
    else steps.push([t, count]);
  }
  if (steps.length) steps.push([end, steps[steps.length - 1][1]]);
  return steps;
}

/** A point's history as status spans from `start` to `end`; time before its first entry has no span. */
export function statusSegments(
  entries: { s: string; lu: number }[] = [],
  start: number,
  end: number,
): { from: number; to: number; status: Availability }[] {
  return entries
    .map((e, i) => ({
      from: Math.max(e.lu * 1000, start),
      to: Math.min(entries[i + 1] ? entries[i + 1].lu * 1000 : end, end),
      status: availability(e.s),
    }))
    .filter((s) => s.to > s.from);
}

/** Total and longest time occupied; a no-data gap (a restart) does not end an occupation. */
export function occupiedStats(segments: { from: number; to: number; status: Availability }[]): {
  total: number;
  longest: number;
} {
  let total = 0;
  let longest = 0;
  let run = 0;
  for (const s of segments) {
    if (s.status === 'occupied') {
      total += s.to - s.from;
      run += s.to - s.from;
      longest = Math.max(longest, run);
    } else if (s.status !== 'no_data') run = 0;
  }
  return { total, longest };
}

/**
 * The time-weighted average of a free-count timeline in `slots` equal slots from `start` to `end`.
 * A slot before the timeline begins (a point added since) has no average: undefined.
 */
export function slotAverages(
  steps: [number, number][],
  start: number,
  end: number,
  slots: number,
): (number | undefined)[] {
  const width = (end - start) / slots;
  return Array.from({ length: slots }, (_, i) => {
    const from = start + i * width;
    const to = from + width;
    let covered = 0;
    let sum = 0;
    steps.forEach(([t, n], j) => {
      const overlap = Math.min(steps[j + 1]?.[0] ?? end, to) - Math.max(t, from);
      if (overlap > 0) {
        covered += overlap;
        sum += n * overlap;
      }
    });
    return covered ? sum / covered : undefined;
  });
}

declare global {
  interface Window {
    customCards?: {
      type: string;
      name: string;
      description: string;
      documentationURL: string;
      preview?: boolean;
      getEntitySuggestion?: (hass: HomeAssistant, entityId: string) => { config: Record<string, unknown> } | null;
    }[];
    customBadges?: { type: string; name: string; description: string; documentationURL: string; preview?: boolean }[];
    loadCardHelpers(): Promise<LovelaceHelpers>;
  }
}

export class ChargeSpotCard extends LitElement implements LovelaceCard {
  @property({ attribute: false }) public hass!: HomeAssistant;
  @state() private _config!: ChargeSpotCardConfig;
  // Sites the user folded or unfolded, i.e. those that differ from the configured default.
  @state() private _toggled = new Set<string>();
  @state() private _history: HistoryStates = {};
  private _historyAt = 0;
  private _fetches = 0;
  // The site whose history dialog is open.
  @state() private _dialog?: string;
  // Last seen value per point (status) and site (free count), and when it changed, to animate live changes.
  private _seen = new Map<string, { value: string; at: number }>();
  private _ticker?: number;

  // The occupied-since times move on even when no state does.
  public connectedCallback(): void {
    super.connectedCallback();
    this._ticker = window.setInterval(() => {
      this.requestUpdate();
      if (Date.now() - this._historyAt > TREND_REFRESH_MS) this._fetchHistory();
    }, 60_000);
  }

  public disconnectedCallback(): void {
    super.disconnectedCallback();
    window.clearInterval(this._ticker);
  }

  public setConfig(config: ChargeSpotCardConfig): void {
    if (!config || !Array.isArray(config.entities)) {
      throw new Error('You need to define a list of charging point entities');
    }
    this._config = config;
    this._historyAt = 0;
  }

  protected updated(): void {
    if (this.hass && this._config && !this._historyAt) this._fetchHistory();
  }

  private get _periodMs(): number {
    return (this._config.trend_hours || DEFAULT_TREND_HOURS) * 3_600_000;
  }

  private async _fetchHistory(): Promise<void> {
    this._historyAt = Date.now();
    const fetch = ++this._fetches;
    const entityIds = this._config.entities.filter((id) => this.hass.states[id]);
    if (!entityIds.length) return;
    try {
      const history = await queryHistory(this.hass, entityIds, this._periodMs);
      // A newer fetch (after a config change) may have started meanwhile; its answer wins.
      if (fetch === this._fetches) this._history = history;
    } catch {
      // No recorder, or a user without history access: the card works without the trend.
    }
  }

  private _openHistory(station: Station): void {
    this._dialog = station.key;
  }

  private _renderDialog(stations: Station[]): TemplateResult | typeof nothing {
    const station = stations.find((s) => s.key === this._dialog);
    return station
      ? html`<chargespot-history
          .hass=${this.hass}
          .station=${station}
          .labels=${this._config.labels ?? {}}
          @closed=${() => (this._dialog = undefined)}
        ></chargespot-history>`
      : nothing;
  }

  private _renderTrend(station: Station): TemplateResult | typeof nothing {
    if (this._config.trend === false) return nothing;
    const period = this._periodMs;
    const end = Date.now();
    const start = end - period;
    const steps = freeTimeline(
      this._history,
      station.points.map((p) => p.entityId),
      start,
      end,
    );
    // Wait for one full slot of history: a lone sliver at the right edge reads as a glitch.
    if (steps.length < 2 || end - steps[0][0] < period / TREND_SLOTS) return nothing;
    const total = station.points.length;
    const lang = this.hass.language;
    const time = new Intl.DateTimeFormat(
      lang,
      period > 24 * 3_600_000
        ? { weekday: 'short', hour: '2-digit', minute: '2-digit' }
        : { hour: '2-digit', minute: '2-digit' },
    );
    const number = new Intl.NumberFormat(lang, { maximumFractionDigits: 1 });
    const slot = period / TREND_SLOTS;
    const label = localize(this.hass, 'card.trend', { hours: Math.round(period / 3_600_000) });
    return html`
      <button class="trend-button" title=${label} @click=${() => this._openHistory(station)}>
        <svg class="trend" viewBox="0 0 ${TREND_SLOTS} 20" preserveAspectRatio="none" role="img" aria-label=${label}>
          ${slotAverages(steps, start, end, TREND_SLOTS).map((avg, i) => {
            if (avg === undefined) return nothing;
            // Same colours as the counts: green above a third free, yellow below, red when none is free.
            const level = avg === 0 ? 'out_of_order' : avg / total <= 1 / 3 ? 'occupied' : 'available';
            const height = 2 + (avg / total) * 18;
            return svg`<rect class=${level} x=${i + 0.15} y=${20 - height} width="0.7" height=${height}>
            <title>${localize(this.hass, 'card.trend_slot', {
              from: time.format(start + i * slot),
              to: time.format(start + (i + 1) * slot),
              free: number.format(avg),
              total,
            })}</title>
          </rect>`;
          })}
        </svg>
      </button>
    `;
  }

  public static async getConfigElement(): Promise<LovelaceCardEditor> {
    // Loading a core editor pulls in ha-form and the entity selector the editor relies on.
    const helpers = await window.loadCardHelpers();
    const entitiesCard = await helpers.createCardElement({ type: 'entities', entities: [] });
    await (
      entitiesCard.constructor as LovelaceCardConstructor & { getConfigElement(): Promise<LovelaceCardEditor> }
    ).getConfigElement();

    await import('./editor.js');
    return document.createElement(EDITOR_ELEMENT_NAME) as LovelaceCardEditor;
  }

  /** All charging points the supported integrations know, or only those at the site of `around`. */
  // HA passes (hass, entities, entitiesFallback); the card picks its own points instead.
  // One site keeps the picker preview small; the editor adds more.
  public static getStubConfig(hass?: HomeAssistant): Record<string, unknown> {
    const [site] = hass ? groupStations(hass, supportedSensors(hass)) : [];
    return { entities: site ? site.points.map((p) => p.entityId) : [] };
  }

  /** The picker suggests the card, with the point's whole site, for a charging point sensor of a supported integration. */
  public static getEntitySuggestion(hass: HomeAssistant, entityId: string): { config: Record<string, unknown> } | null {
    const entry = hass?.entities?.[entityId];
    if (!SUPPORTED_PLATFORMS.includes(entry?.platform ?? '') || !entityId.startsWith('sensor.')) return null;
    const site = groupStations(hass, supportedSensors(hass)).find((s) => s.points.some((p) => p.entityId === entityId));
    return {
      config: { type: `custom:${ELEMENT_NAME}`, entities: site ? site.points.map((p) => p.entityId) : [entityId] },
    };
  }

  /** Masonry rows: one for the title, per site its header plus a point each, or two when it starts folded. */
  public getCardSize(): number {
    if (!this.hass || !this._config) return (this._config?.entities.length ?? 0) + 1;
    const stations = groupStations(this.hass, this._config.entities);
    return stations.reduce((rows, s) => rows + (this._config.collapsed ? 2 : 1 + s.points.length), 1);
  }

  public getGridOptions(): LovelaceGridOptions {
    const tile = this._config?.layout === 'tile';
    return { columns: 6, min_columns: tile ? 3 : 4, rows: 'auto', min_rows: tile ? 1 : 2 };
  }

  private _toggle(key: string): void {
    const toggled = new Set(this._toggled);
    if (!toggled.delete(key)) toggled.add(key);
    this._toggled = toggled;
  }

  private _moreInfo(entityId: string): void {
    this.dispatchEvent(new CustomEvent('hass-more-info', { detail: { entityId }, bubbles: true, composed: true }));
  }

  private _renderPoint(entityId: string, stateObj?: HassEntity): TemplateResult {
    if (!stateObj) {
      return html`<div class="warning">${localize(this.hass, 'card.entity_not_found', { entity: entityId })}</div>`;
    }
    const { label, icon, power } = describePoint(stateObj, this.hass.language);
    const custom = this._config.labels?.[entityId];
    const status = availability(stateObj.state);
    const id = evseId(this.hass, entityId, stateObj);
    let since = '';
    if (status === 'occupied' || status === 'out_of_order') {
      // A change newer than the last history fetch is not in it yet; last_changed has it then.
      const fromHistory = changedSince(this._history[entityId], status);
      const start = fromHistory?.since ?? Date.parse(stateObj.last_changed);
      const duration = formatDuration(Date.now() - start, this.hass.language);
      // "At least" only when the history reaches back to the start of the period, not for a point added since.
      const atLeast = fromHistory?.atLeast && fromHistory.since - (this._historyAt - this._periodMs) < 60_000;
      since = localize(this.hass, 'card.since', { duration: atLeast ? `> ${duration}` : duration });
    }

    const changed = this._justChanged(entityId, status);
    return html`
      <button
        class="point ${changed ? 'changed' : ''}"
        style="--cs-flash: var(--cs-${status})"
        @click=${() => this._moreInfo(entityId)}
      >
        <ha-icon class="plug ${status}" .icon=${icon}></ha-icon>
        <span class="info">
          <span class="plugs"
            >${custom ?? label}${!custom && power ? html`<span class="power"> · ${power}</span>` : nothing}</span
          >
          ${custom ? html`<span class="power">${[label, power].filter(Boolean).join(' · ')}</span>` : nothing}
          ${id ? html`<span class="evse-id">${splitEvseId(id)[0]}<strong>${splitEvseId(id)[1]}</strong></span>` : nothing}
        </span>
        <span class="state">
          <span class="status ${status}">${localize(this.hass, `card.status.${status}`)}</span>
          ${since ? html`<span class="since">${since}</span>` : nothing}
        </span>
      </button>
    `;
  }

  /**
   * Whether `key` changed to `value` in the last two seconds. The first value seen is not a change,
   * so nothing animates on page load. A render after the two seconds drops the class again, so the
   * next change adds it anew and the animation plays again.
   */
  private _justChanged(key: string, value: string): boolean {
    const seen = this._seen.get(key);
    if (!seen) this._seen.set(key, { value, at: 0 });
    else if (seen.value !== value) {
      this._seen.set(key, { value, at: Date.now() });
      setTimeout(() => this.requestUpdate(), CHANGE_MS);
    }
    return Date.now() - (this._seen.get(key)?.at ?? 0) < CHANGE_MS;
  }

  private _renderKinds(station: Station): TemplateResult[] {
    const kinds = summarizeKinds(station.points, this.hass.language);
    // With a single kind the header's count already says it all.
    const counted = kinds.length > 1;
    return kinds.map(
      (kind) => html`
        <div class="kind">
          <ha-icon class="plug ${kind.free ? 'available' : 'occupied'}" .icon=${kind.icon}></ha-icon>
          <span class="kind-label"
            >${kind.label}${kind.power ? html`<span class="power"> · ${kind.power}</span>` : nothing}</span
          >
          ${
            counted
              ? html`<span class="kind-count ${kind.free ? 'available' : 'occupied'}"
                  >${localize(this.hass, 'card.free', { free: kind.free, total: kind.total })}</span
                >`
              : nothing
          }
        </div>
      `,
    );
  }

  private _renderStation(station: Station, distance?: number): TemplateResult {
    // A missing entity has no address, so it is its own group: show the warning without a header.
    if (!station.points[0].stateObj) return this._renderPoint(station.points[0].entityId);
    const free = freeCount(station);
    // Points of a folded site are not drawn, but their status is tracked so unfolding shows no stale change.
    for (const p of station.points) this._justChanged(p.entityId, availability(p.stateObj?.state));
    const freeChanged = this._justChanged(`site:${station.key}`, String(free));
    const total = station.points.length;
    const open = Boolean(this._config.collapsed) === this._toggled.has(station.key);
    return html`
      <div class="station">
        <div class="head">
          <button class="header" aria-expanded=${open} @click=${() => this._toggle(station.key)}>
            <ha-icon class="chevron ${open ? 'open' : ''}" .icon=${'mdi:chevron-right'}></ha-icon>
            <span class="name">${station.name}</span>
          </button>
          ${this._renderTrend(station)}
          <span class="summary ${free ? 'available' : 'occupied'} ${freeChanged ? 'changed' : ''}">
            ${localize(this.hass, 'card.free', { free, total })}
          </span>
        </div>
        <div class="address-row">
          ${
            station.address
              ? html`<a
                  class="address"
                  href=${mapUrl(station, this._config.map_provider)}
                  target="_blank"
                  rel="noopener noreferrer"
                  >${station.address}</a
                >`
              : nothing
          }
          ${distance !== undefined ? html`<span class="distance">${this._distance(distance)}</span>` : nothing}
          ${
            free && this._config.navigate !== false
              ? html`<a
                  class="navigate"
                  href=${navUrl(station, this._config.map_provider)}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <ha-icon .icon=${'mdi:navigation-variant'}></ha-icon>${localize(this.hass, 'card.navigate')}
                </a>`
              : nothing
          }
        </div>
        ${open ? station.points.map((p) => this._renderPoint(p.entityId, p.stateObj)) : this._renderKinds(station)}
      </div>
    `;
  }

  private _distance(km: number): string {
    return formatDistance(km, this.hass.language, this.hass.config?.unit_system?.length === 'mi');
  }

  private _renderTile(station: Station, distance?: number): TemplateResult {
    if (!station.points[0].stateObj) return this._renderPoint(station.points[0].entityId);
    const free = freeCount(station);
    const changed = this._justChanged(`site:${station.key}`, String(free));
    const state = [
      localize(this.hass, 'card.free', { free, total: station.points.length }),
      distance !== undefined ? this._distance(distance) : '',
    ];
    return html`
      <button
        class="tile ${free ? 'available' : 'occupied'} ${changed ? 'changed' : ''}"
        @click=${() => this._openHistory(station)}
      >
        <span class="tile-icon"><ha-icon .icon=${'mdi:ev-station'}></ha-icon></span>
        <span class="tile-info">
          <span class="name">${station.name}</span>
          <span class="tile-state">${state.filter(Boolean).join(' · ')}</span>
        </span>
      </button>
    `;
  }

  protected render(): TemplateResult {
    if (!this._config || !this.hass) return html``;
    const { plugs, min_power } = this._config;
    // Filtered points are left out entirely, so the counts and the trend cover only what fits the car.
    const entities = this._config.entities.filter(
      (id) => !this.hass.states[id] || pointMatches(this.hass.states[id], plugs, min_power),
    );
    const stations = groupStations(this.hass, entities, this._config.names);
    const origin = this._config.distance_from ? positionOf(this.hass.states[this._config.distance_from]) : undefined;
    const shown = arrangeStations(stations, origin, this._config);
    const tile = this._config.layout === 'tile';
    const empty = !this._config.entities.length
      ? 'card.no_entities'
      : stations.length
        ? 'card.none_free'
        : 'card.none_match';
    return html`
      <ha-card .header=${this._config.title}>
        <div class="card-content ${tile ? 'tiles' : ''}">
          ${
            shown.length
              ? shown.map(({ station, distance }) =>
                  tile ? this._renderTile(station, distance) : this._renderStation(station, distance),
                )
              : html`<div class="warning">${localize(this.hass, empty)}</div>`
          }
        </div>
        ${this._renderDialog(stations)}
      </ha-card>
    `;
  }

  static styles = css`
    ${unsafeCSS(styles)}
  `;
}

// Defined by hand: a duplicate Lovelace resource loads the bundle twice, and a second define() throws.
if (!customElements.get(ELEMENT_NAME)) {
  customElements.define(ELEMENT_NAME, ChargeSpotCard);
}

if (typeof window !== 'undefined') {
  window.customCards = window.customCards || [];
  if (!window.customCards.some((card) => card.type === ELEMENT_NAME)) {
    window.customCards.push({
      type: ELEMENT_NAME,
      name: 'ChargeSpot Card',
      description: 'Shows the live availability of public EV charging stations.',
      documentationURL: 'https://github.com/timmaurice/lovelace-chargespot-card',
      preview: true,
      getEntitySuggestion: (hass: HomeAssistant, entityId: string) =>
        ChargeSpotCard.getEntitySuggestion(hass, entityId),
    });
  }
}

/** Home Assistant's history API, without attributes: only the states are needed. */
function queryHistory(hass: HomeAssistant, entityIds: string[], periodMs: number): Promise<HistoryStates> {
  return hass.callWS<HistoryStates>({
    type: 'history/history_during_period',
    start_time: new Date(Date.now() - periodMs).toISOString(),
    entity_ids: entityIds,
    minimal_response: true,
    no_attributes: true,
  });
}

/**
 * A modal with every point of a site as a timeline coloured by status, over 24 hours or 7 days.
 * The card and the badge open it; it fires `closed` when the user closes it.
 */
export class ChargeSpotHistory extends LitElement {
  @property({ attribute: false }) public hass!: HomeAssistant;
  @property({ attribute: false }) public station!: Station;
  @property({ attribute: false }) public labels: Record<string, string> = {};
  @state() private _hours = 24;
  @state() private _history: HistoryStates = {};
  private _fetches = 0;

  protected firstUpdated(): void {
    this.shadowRoot!.querySelector('dialog')?.showModal();
    this._load(24);
  }

  private async _load(hours: number): Promise<void> {
    this._hours = hours;
    this._history = {};
    const fetch = ++this._fetches;
    try {
      const history = await queryHistory(
        this.hass,
        this.station.points.map((p) => p.entityId),
        hours * 3_600_000,
      );
      if (fetch === this._fetches) this._history = history;
    } catch {
      // Without history the dialog shows the points without lanes.
    }
  }

  protected render(): TemplateResult | typeof nothing {
    const { station } = this;
    if (!station || !this.hass) return nothing;
    const period = this._hours * 3_600_000;
    const end = Date.now();
    const start = end - period;
    const lang = this.hass.language;
    const time = new Intl.DateTimeFormat(
      lang,
      this._hours > 24
        ? { weekday: 'short', hour: '2-digit', minute: '2-digit' }
        : { hour: '2-digit', minute: '2-digit' },
    );
    const close = (ev: Event) => (ev.currentTarget as HTMLElement).closest('dialog')!.close();
    return html`
      <dialog
        aria-label=${station.name}
        @close=${() => this.dispatchEvent(new Event('closed'))}
        @click=${(ev: Event) => ev.target === ev.currentTarget && (ev.currentTarget as HTMLDialogElement).close()}
      >
        <div class="dialog-head">
          <span class="dialog-title">${station.name}</span>
          ${[24, 168].map(
            (hours) =>
              html`<button class="period ${hours === this._hours ? 'active' : ''}" @click=${() => this._load(hours)}>
                ${localize(this.hass, hours === 24 ? 'card.period_day' : 'card.period_week')}
              </button>`,
          )}
          <button class="close" aria-label=${localize(this.hass, 'card.close')} @click=${close}>
            <ha-icon .icon=${'mdi:close'}></ha-icon>
          </button>
        </div>
        ${station.points.map(({ entityId, stateObj }) => {
          const segments = statusSegments(this._history[entityId], start, end);
          const { total, longest } = occupiedStats(segments);
          const id = evseId(this.hass, entityId, stateObj);
          const name = this.labels[entityId] ?? (stateObj ? describePoint(stateObj, lang).label : entityId);
          return html`
            <div class="lane">
              <span class="lane-name">${[name, id && splitEvseId(id)[1]].filter(Boolean).join(' · ')}</span>
              <span class="lane-stats">
                ${
                  total
                    ? localize(this.hass, 'card.occupied_total', {
                        total: formatDuration(total, lang),
                        longest: formatDuration(longest, lang),
                      })
                    : localize(this.hass, 'card.never_occupied')
                }
              </span>
              <svg class="timeline" viewBox="0 0 1000 10" preserveAspectRatio="none" role="img" aria-label=${name}>
                ${segments.map(
                  (s) =>
                    svg`<rect class=${s.status} x=${((s.from - start) / period) * 1000} y="0"
                      width=${((s.to - s.from) / period) * 1000} height="10">
                      <title>${time.format(s.from)}–${time.format(s.to)}: ${localize(this.hass, `card.status.${s.status}`)}</title>
                    </rect>`,
                )}
              </svg>
            </div>
          `;
        })}
        <div class="axis"><span>${time.format(start)}</span><span>${localize(this.hass, 'card.now')}</span></div>
      </dialog>
    `;
  }

  static styles = css`
    ${unsafeCSS(historyStyles)}
  `;
}

if (!customElements.get('chargespot-history')) customElements.define('chargespot-history', ChargeSpotHistory);
