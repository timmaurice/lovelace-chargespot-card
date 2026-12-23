export interface LovelaceGridOptions {
  columns?: number | 'full';
  min_columns?: number;
  rows?: number | 'auto';
  min_rows?: number;
}

export interface HassDevice {
  id: string;
  name: string;
  name_by_user?: string;
  manufacturer?: string;
  identifiers?: [string, string][];
}

export interface HomeAssistant {
  states: { [entity_id: string]: HassEntity };
  entities: { [entity_id: string]: HassEntityRegistryDisplayEntry };
  devices: { [deviceId: string]: HassDevice };
  language: string;
  config?: { unit_system?: { length?: string } };
  callWS<T>(message: { type: string; [key: string]: unknown }): Promise<T>;
}

export interface HassEntity {
  entity_id: string;
  state: string;
  attributes: {
    friendly_name?: string;
    icon?: string;
    [key: string]: unknown;
  };
  last_changed: string;
  last_updated: string;
}

export interface HassEntityRegistryDisplayEntry {
  entity_id: string;
  device_id?: string;
  platform?: string;
  translation_key?: string;
}

export interface LovelaceCard extends HTMLElement {
  hass?: HomeAssistant;
  setConfig(config: LovelaceCardConfig): void;
  getCardSize?(): number | Promise<number>;
}

export interface LovelaceCardConfig {
  type: string;
  [key: string]: unknown;
}

export interface LovelaceCardEditor extends HTMLElement {
  hass?: HomeAssistant;
  setConfig(config: LovelaceCardConfig): void;
}

export interface ChargeSpotCardConfig extends LovelaceCardConfig {
  title?: string;
  /** Sum up the free points of all shown sites in the title row. */
  title_summary?: boolean;
  entities: string[];
  /** Sites start folded to their header; a tap on the header unfolds them. */
  collapsed?: boolean;
  /** Site names to show instead of the provider's, keyed by the site's address as the card shows it. */
  names?: Record<string, string>;
  /** Parking spaces of sites where several plugs share one, keyed like `names`: no more points count as free. */
  spaces?: Record<string, number>;
  /** Own names for single points, keyed by entity id, e.g. "Left"; the plugs move to the second line. */
  labels?: Record<string, string>;
  map_provider?: 'google' | 'apple' | 'waze';
  /** false hides the free-count trend; the history is still read for the occupied-since times. */
  trend?: boolean;
  /** How far back the trend and the history reach, in hours (default 24). */
  trend_hours?: number;
  /** How long a point freed after being occupied says "just freed", in minutes (default 5, 0 = never). */
  just_freed_minutes?: number;
  /** Entity with a position (zone, person, device tracker) to show each site's distance from. */
  distance_from?: string;
  /** The car's range sensor: sites farther away in a straight line are greyed out; needs `distance_from`. */
  range_entity?: string;
  /** Nearest site first; needs `distance_from`. Sites without a position go last. */
  sort_by_distance?: boolean;
  /** Hide sites without a free point. */
  only_free?: boolean;
  /** Only points with one of these plugs ("Type 2", "CCS", "CHAdeMO", "Type 1", "CCS1", "Tesla", "Schuko", "Type J"). */
  plugs?: string[];
  /** Only points with a connector of at least this power in kW (together with `plugs`, the same connector). */
  min_power?: number;
  /** Show the "Navigate" link at sites with a free point (default true). */
  navigate?: boolean;
  /** `tile`: one compact tile per site, which opens the history dialog; `compact`: one row per site. */
  layout?: 'list' | 'tile' | 'compact';
  /** Estimate from the history when busy points free up (list layout), clearly marked as an estimate. */
  free_soon?: boolean;
  /** Home Assistant's action on a tap on a point or tile (default: the point's details, a tile's history). */
  tap_action?: Record<string, unknown>;
  /** Home Assistant's action on holding a point or tile (default: none). */
  hold_action?: Record<string, unknown>;
}

/** The recorder's minimal history: state and last-updated time in epoch seconds. */
export type HistoryStates = Record<string, { s: string; lu: number }[]>;

/** One plug of a charging point, as the chargecloud integration lists it in `connectors`. */
export type Availability = 'available' | 'occupied' | 'out_of_order' | 'closed' | 'unknown' | 'no_data';

/** What the card needs to know about one integration; see src/vendors. */
export interface Vendor {
  /** The integration's domain, as the entity registry names its platform. */
  platform: string;
  /** The domain of its charge point entities, `sensor` when left out. */
  domain?: string;
  /** For binary sensors: the status that on and off stand for, which is all the recorder keeps. */
  onOff?: [on: string, off: string];
  /** The point's status from its attributes, when the state itself says less (e.g. only on or off). */
  status?: (attributes: HassEntity['attributes'], hass: HomeAssistant, entityId: string) => string | undefined;
  /** The entity that is off while the station is closed, for points whose on or off then says occupied. */
  openSensor?: (hass: HomeAssistant, entityId: string) => string | undefined;
  /** Which of its sensors are charge points, when it also makes others (counts, power); all sensors without. */
  isPoint?: (entry: HassEntityRegistryDisplayEntry) => boolean;
  /** Status names beyond the OCPI ones every provider shares. */
  statuses?: Record<string, Availability>;
  /** The connectors from the point's attributes, when it has no `connectors` attribute in the card's form. */
  connectors?: (attributes: HassEntity['attributes']) => Connector[] | undefined;
  /** When the status last changed according to the operator, as an ISO time. */
  changedAt?: (attributes: HassEntity['attributes']) => string | undefined;
  /** Attributes a point lacks, gathered elsewhere (e.g. from its site's sensor), with the point's own winning. */
  details?: (hass: HomeAssistant, entityId: string) => HassEntity['attributes'] | undefined;
  /** Tidies a site name the integration sends. */
  siteName?: (name: string) => string;
  /** Whether the provider says the point's live data is outdated. */
  outdated?: (hass: HomeAssistant, entityId: string) => boolean;
  /** The site's operator, as a better title than an address-only site name. */
  operator?: (hass: HomeAssistant, entityId: string) => string | undefined;
}

export interface Connector {
  standard?: string;
  power_type?: string;
  max_power?: number;
}
