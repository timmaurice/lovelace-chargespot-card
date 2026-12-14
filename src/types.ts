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
}

export interface HomeAssistant {
  states: { [entity_id: string]: HassEntity };
  entities: { [entity_id: string]: HassEntityRegistryDisplayEntry };
  devices: { [deviceId: string]: HassDevice };
  language: string;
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
}

/** One plug of a charging point, as the chargecloud integration lists it in `connectors`. */
export interface Connector {
  standard?: string;
  power_type?: string;
  max_power?: number;
}
