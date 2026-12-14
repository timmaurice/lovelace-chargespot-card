import { LitElement, TemplateResult, html } from 'lit';
import { property, state } from 'lit/decorators.js';
import { ChargeSpotCardConfig, HomeAssistant, LovelaceCardEditor } from './types.js';
import { localize } from './localize';
import { SUPPORTED_PLATFORMS } from './chargespot-card';

const EDITOR_ELEMENT_NAME = 'chargespot-card-editor';

const MAP_PROVIDERS = ['google', 'apple', 'waze'] as const;

const schema = (hass: HomeAssistant) => [
  { name: 'title', selector: { text: {} } },
  { name: 'collapsed', selector: { boolean: {} } },
  {
    name: 'map_provider',
    selector: {
      select: {
        mode: 'dropdown',
        options: MAP_PROVIDERS.map((value) => ({ value, label: localize(hass, `editor.map_providers.${value}`) })),
      },
    },
  },
  {
    name: 'entities',
    selector: {
      entity: { multiple: true, filter: SUPPORTED_PLATFORMS.map((integration) => ({ integration, domain: 'sensor' })) },
    },
  },
  { name: 'names', selector: { object: {} } },
];

export class ChargeSpotCardEditor extends LitElement implements LovelaceCardEditor {
  @property({ attribute: false }) public hass!: HomeAssistant;
  @state() private _config!: ChargeSpotCardConfig;

  public setConfig(config: ChargeSpotCardConfig): void {
    this._config = config;
  }

  private _valueChanged(ev: CustomEvent<{ value: ChargeSpotCardConfig }>): void {
    const config = { ...ev.detail.value, entities: ev.detail.value.entities ?? [] };
    if (!config.title) delete config.title;
    if (!config.collapsed) delete config.collapsed;
    if (!config.map_provider || config.map_provider === 'google') delete config.map_provider;
    if (!config.names || !Object.keys(config.names).length) delete config.names;
    this.dispatchEvent(new CustomEvent('config-changed', { detail: { config }, bubbles: true, composed: true }));
  }

  protected render(): TemplateResult {
    if (!this.hass || !this._config) return html``;
    return html`
      <ha-form
        .hass=${this.hass}
        .data=${{ map_provider: 'google', ...this._config }}
        .schema=${schema(this.hass)}
        .computeLabel=${(s: { name: string }) => localize(this.hass, `editor.${s.name}`)}
        @value-changed=${this._valueChanged}
      ></ha-form>
    `;
  }
}

if (!customElements.get(EDITOR_ELEMENT_NAME)) {
  customElements.define(EDITOR_ELEMENT_NAME, ChargeSpotCardEditor);
}
