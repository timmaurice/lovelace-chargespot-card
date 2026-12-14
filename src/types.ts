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
  entities: string[];
  /** Sites start folded to their header; a tap on the header unfolds them. */
  collapsed?: boolean;
  /** Site names to show instead of the provider's, keyed by the site's address as the card shows it. */
  names?: Record<string, string>;
  /** Own names for single points, keyed by entity id, e.g. "Left"; the plugs move to the second line. */
  labels?: Record<string, string>;
  map_provider?: 'google' | 'apple' | 'waze';
  /** false hides the free-count trend; the history is still read for the occupied-since times. */
  trend?: boolean;
  /** How far back the trend and the history reach, in hours (default 24). */
  trend_hours?: number;
  /** Entity with a position (zone, person, device tracker) to show each site's distance from. */
  distance_from?: string;
  /** Nearest site first; needs `distance_from`. Sites without a position go last. */
  sort_by_distance?: boolean;
  /** Hide sites without a free point. */
  only_free?: boolean;
  /** Only points with one of these plugs ("Type 2", "CCS", "CHAdeMO", "Tesla", "Schuko"). */
  plugs?: string[];
  /** Only points with a connector of at least this power in kW (together with `plugs`, the same connector). */
  min_power?: number;
  /** Show the "Navigate" link at sites with a free point (default true). */
  navigate?: boolean;
  /** `tile`: one compact tile per site, which opens the history dialog. */
  layout?: 'list' | 'tile';
}

/** The recorder's minimal history: state and last-updated time in epoch seconds. */
export type HistoryStates = Record<string, { s: string; lu: number }[]>;

/** One plug of a charging point, as the chargecloud integration lists it in `connectors`. */
export interface Connector {
  standard?: string;
  power_type?: string;
  max_power?: number;
}
