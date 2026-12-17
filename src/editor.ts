import { LitElement, TemplateResult, css, html, nothing, unsafeCSS } from 'lit';
import { property, state } from 'lit/decorators.js';
import { ChargeSpotCardConfig, HomeAssistant, LovelaceCardEditor } from './types.js';
import { localize } from './localize';
import styles from './styles/editor.styles.scss';
import { cleanSiteName, describePoint, evseId, knownSites, PLUG_LABELS, pointState, Station } from './utils';
import type { ChargeSpotBadgeConfig } from './chargespot-badge';

const EDITOR_ELEMENT_NAME = 'chargespot-card-editor';

const MAP_PROVIDERS = ['google', 'apple', 'waze'] as const;
const LAYOUTS = ['list', 'tile', 'compact'] as const;

/** "Name (2 charging points)", as the site lists show a site. */
function siteLabel(hass: HomeAssistant, site: Station): string {
  const count = site.points.length;
  // An operator's name alone does not tell two of its sites apart.
  const address = cleanSiteName(site.address);
  const name = site.address && address !== site.name ? `${site.name}, ${address}` : site.name;
  return `${name} (${localize(hass, count === 1 ? 'editor.point' : 'editor.points', { count })})`;
}

/** The sites with at least one picked point, in the order the card shows them. */
export function pickedSites(sites: Station[], entities: string[]): Station[] {
  const first = (s: Station) => Math.min(...s.points.map((p) => entities.indexOf(p.entityId)).filter((i) => i >= 0));
  return sites.filter((s) => s.points.some((p) => entities.includes(p.entityId))).sort((a, b) => first(a) - first(b));
}

/** Adds the points of newly ticked sites and drops those of unticked ones, keeping hand-picked points. */
export function applySites(entities: string[], sites: Station[], before: string[], after: string[]): string[] {
  const pointsOf = (keys: string[]) =>
    sites.filter((s) => keys.includes(s.key)).flatMap((s) => s.points.map((p) => p.entityId));
  const removed = new Set(pointsOf(before.filter((k) => !after.includes(k))));
  const kept = entities.filter((id) => !removed.has(id));
  return [...kept, ...pointsOf(after.filter((k) => !before.includes(k))).filter((id) => !kept.includes(id))];
}

/** Rebuilds the entity list in the given site order; points outside any known site stay at the end. */
export function orderBySites(entities: string[], order: Station[]): string[] {
  const inSite = order.flatMap((s) => entities.filter((id) => s.points.some((p) => p.entityId === id)));
  return [...inSite, ...entities.filter((id) => !inSite.includes(id))];
}

const select = (hass: HomeAssistant, key: string, values: readonly string[]) => ({
  select: {
    mode: 'dropdown',
    options: values.map((value) => ({ value, label: localize(hass, `editor.${key}.${value}`) })),
  },
});

/** A folded group in the form; `flatten` keeps its fields at the top level of the config. */
const group = (name: string, icon: string, schema: object[]) => ({
  type: 'expandable',
  name,
  icon,
  flatten: true,
  schema,
});

// Tiles have no folding, trend bars or address links, so their options are left out.
const settingsSchema = (hass: HomeAssistant, config: ChargeSpotCardConfig) => [
  { name: 'title', selector: { text: {} } },
  { name: 'title_summary', selector: { boolean: {} } },
  { name: 'layout', required: true, selector: select(hass, 'layouts', LAYOUTS) },
  ...(config.layout === 'tile'
    ? []
    : config.layout === 'compact'
      ? // Compact rows have only the bars of all display options.
        [
          group('display', 'mdi:view-list', [
            { name: 'trend', selector: { boolean: {} } },
            ...(config.trend === false
              ? []
              : [
                  {
                    name: 'trend_hours',
                    selector: { number: { min: 1, max: 168, step: 1, mode: 'box', unit_of_measurement: 'h' } },
                  },
                ]),
          ]),
        ]
      : [
          group('display', 'mdi:view-list', [
            { name: 'collapsed', selector: { boolean: {} } },
            { name: 'trend', selector: { boolean: {} } },
            ...(config.trend === false
              ? []
              : [
                  {
                    name: 'trend_hours',
                    selector: { number: { min: 1, max: 168, step: 1, mode: 'box', unit_of_measurement: 'h' } },
                  },
                ]),
            {
              name: 'just_freed_minutes',
              selector: { number: { min: 0, max: 60, step: 1, mode: 'box', unit_of_measurement: 'min' } },
            },
            { name: 'free_soon', selector: { boolean: {} } },
            { name: 'navigate', selector: { boolean: {} } },
            { name: 'tap_action', selector: { ui_action: {} } },
            { name: 'hold_action', selector: { ui_action: {} } },
            { name: 'map_provider', required: true, selector: select(hass, 'map_providers', MAP_PROVIDERS) },
          ]),
        ]),
  group('distance', 'mdi:map-marker-distance', [
    { name: 'distance_from', selector: { entity: { domain: ['zone', 'person', 'device_tracker'] } } },
    // Sorting by distance needs a place to measure from.
    ...(config.distance_from
      ? [
          { name: 'sort_by_distance', selector: { boolean: {} } },
          { name: 'range_entity', selector: { entity: { domain: 'sensor' } } },
        ]
      : []),
    { name: 'only_free', selector: { boolean: {} } },
  ]),
  group('filter', 'mdi:filter-variant', [
    { name: 'plugs', selector: { select: { multiple: true, mode: 'list', options: PLUG_LABELS } } },
    { name: 'min_power', selector: { number: { min: 0, max: 400, step: 1, mode: 'box', unit_of_measurement: 'kW' } } },
  ]),
];

const NAME_SCHEMA = [{ name: 'name', selector: { text: {} } }];
// Where several plugs share a parking space: how many the site has, no more than its points.
const spacesField = (site?: Station) => ({
  name: 'spaces',
  selector: { number: { min: 1, max: site?.points.length ?? 99, mode: 'box' } },
});

export class ChargeSpotCardEditor extends LitElement implements LovelaceCardEditor {
  @property({ attribute: false }) public hass!: HomeAssistant;
  @state() private _config!: ChargeSpotCardConfig;
  // Sites whose point name fields are unfolded.
  @state() private _labelsOpen = new Set<string>();

  public setConfig(config: ChargeSpotCardConfig): void {
    this._config = config;
  }

  private _update(changes: Partial<ChargeSpotCardConfig>): void {
    const config: ChargeSpotCardConfig = {
      ...this._config,
      ...changes,
      entities: changes.entities ?? this._config.entities ?? [],
    };
    if (!config.title) delete config.title;
    if (!config.title_summary) delete config.title_summary;
    if (!config.collapsed) delete config.collapsed;
    if (!config.free_soon) delete config.free_soon;
    if (config.trend !== false) delete config.trend;
    if (config.navigate !== false) delete config.navigate;
    if (!config.trend_hours || config.trend_hours === 24) delete config.trend_hours;
    // 0 is a choice (never), so only an empty field or the default goes.
    if (config.just_freed_minutes === undefined || config.just_freed_minutes === 5) delete config.just_freed_minutes;
    if (!config.map_provider || config.map_provider === 'google') delete config.map_provider;
    if (!config.names || !Object.keys(config.names).length) delete config.names;
    if (!config.spaces || !Object.keys(config.spaces).length) delete config.spaces;
    if (!config.labels || !Object.keys(config.labels).length) delete config.labels;
    if (!config.distance_from) delete config.distance_from;
    if (!config.sort_by_distance || !config.distance_from) delete config.sort_by_distance;
    if (!config.range_entity || !config.distance_from) delete config.range_entity;
    if (!config.only_free) delete config.only_free;
    if (!config.plugs?.length) delete config.plugs;
    if (!config.min_power) delete config.min_power;
    if (!config.layout || config.layout === 'list') delete config.layout;
    if (!config.tap_action) delete config.tap_action;
    if (!config.hold_action) delete config.hold_action;
    this._config = config;
    this.dispatchEvent(new CustomEvent('config-changed', { detail: { config }, bubbles: true, composed: true }));
  }

  private _toggleSite(sites: Station[], site: Station, on: boolean): void {
    const entities = this._config.entities ?? [];
    const before = pickedSites(sites, entities).map((s) => s.key);
    const after = on ? [...before, site.key] : before.filter((k) => k !== site.key);
    this._update({ entities: applySites(entities, sites, before, after) });
  }

  private _moveSite(picked: Station[], oldIndex: number, newIndex: number): void {
    const order = [...picked];
    order.splice(newIndex, 0, ...order.splice(oldIndex, 1));
    this._update({ entities: orderBySites(this._config.entities ?? [], order) });
  }

  /** A site's own name or parking spaces, whichever is given; an empty one drops its entry. */
  private _editSite(site: Station, changes: { name?: string; spaces?: number }): void {
    const names = { ...this._config.names };
    const counts = { ...this._config.spaces };
    if ('name' in changes) {
      if (changes.name) names[site.key] = changes.name;
      else delete names[site.key];
    }
    if ('spaces' in changes) {
      if (changes.spaces && changes.spaces > 0) {
        counts[site.key] = Math.min(Math.round(changes.spaces), site.points.length);
      } else delete counts[site.key];
    }
    this._update({ names, spaces: counts });
  }

  private _toggleLabels(key: string): void {
    const open = new Set(this._labelsOpen);
    if (!open.delete(key)) open.add(key);
    this._labelsOpen = open;
  }

  private _relabel(entityId: string, label: string): void {
    const labels = { ...this._config.labels };
    if (label) labels[entityId] = label;
    else delete labels[entityId];
    this._update({ labels });
  }

  private _removePoint(entityId: string): void {
    this._update({ entities: (this._config.entities ?? []).filter((id) => id !== entityId) });
  }

  private _pointLabel(entityId: string): string {
    const stateObj = pointState(this.hass, entityId);
    const id = stateObj && evseId(this.hass, entityId, stateObj);
    const plugs = stateObj && describePoint(stateObj, this.hass.language, this.hass).label;
    return [id ?? entityId, plugs].filter(Boolean).join(' · ');
  }

  private _renderSite(sites: Station[], site: Station, picked: boolean): TemplateResult {
    return html`
      <div class="item">
        <div class="site">
          ${picked ? html`<ha-icon class="handle" .icon=${'mdi:drag'}></ha-icon>` : nothing}
          <ha-checkbox
            .checked=${picked}
            aria-label=${siteLabel(this.hass, site)}
            @change=${(ev: Event) => this._toggleSite(sites, site, (ev.target as HTMLInputElement).checked)}
          ></ha-checkbox>
          ${
            picked
              ? html`<ha-form
                    class="name"
                    .hass=${this.hass}
                    .data=${{ name: this._config.names?.[site.key] ?? '' }}
                    .schema=${NAME_SCHEMA}
                    .computeLabel=${() => siteLabel(this.hass, site)}
                    @value-changed=${(ev: CustomEvent<{ value: { name?: string } }>) =>
                      this._editSite(site, { name: ev.detail.value.name })}
                  ></ha-form>
                  <button
                    class="labels-toggle"
                    title=${localize(this.hass, 'editor.point_labels')}
                    aria-label=${localize(this.hass, 'editor.point_labels')}
                    aria-expanded=${this._labelsOpen.has(site.key)}
                    @click=${() => this._toggleLabels(site.key)}
                  >
                    <ha-icon .icon=${'mdi:tag-text-outline'}></ha-icon>
                  </button>`
              : html`<span class="label" @click=${() => this._toggleSite(sites, site, true)}
                  >${siteLabel(this.hass, site)}</span
                >`
          }
        </div>
        ${
          picked && this._labelsOpen.has(site.key)
            ? html`<div class="points">
                <ha-form
                  class="name"
                  .hass=${this.hass}
                  .data=${{ spaces: this._config.spaces?.[site.key] }}
                  .schema=${[spacesField(site)]}
                  .computeLabel=${() => localize(this.hass, 'editor.spaces')}
                  .computeHelper=${() => localize(this.hass, 'editor.spaces_helper')}
                  @value-changed=${(ev: CustomEvent<{ value: { spaces?: number } }>) =>
                    this._editSite(site, { spaces: ev.detail.value.spaces })}
                ></ha-form>
                ${site.points.map(
                  ({ entityId }) =>
                    html`<ha-form
                      class="name"
                      .hass=${this.hass}
                      .data=${{ name: this._config.labels?.[entityId] ?? '' }}
                      .schema=${NAME_SCHEMA}
                      .computeLabel=${() => this._pointLabel(entityId)}
                      @value-changed=${(ev: CustomEvent<{ value: { name?: string } }>) =>
                        this._relabel(entityId, ev.detail.value.name ?? '')}
                    ></ha-form>`,
                )}
              </div>`
            : nothing
        }
      </div>
    `;
  }

  protected render(): TemplateResult {
    if (!this.hass || !this._config) return html``;
    const sites = knownSites(this.hass);
    const picked = pickedSites(sites, this._config.entities ?? []);
    const others = sites.filter((s) => !picked.includes(s));
    // Configured points no supported integration knows any more, e.g. a removed sensor: only removable.
    const known = new Set(sites.flatMap((s) => s.points.map((p) => p.entityId)));
    const missing = (this._config.entities ?? []).filter((id) => !known.has(id));
    return html`
      <ha-form
        .hass=${this.hass}
        .data=${{ layout: 'list', map_provider: 'google', navigate: true, trend: true, trend_hours: 24, just_freed_minutes: 5, ...this._config }}
        .schema=${settingsSchema(this.hass, this._config)}
        .computeLabel=${(s: { name: string }) => localize(this.hass, `editor.${s.name}`)}
        @value-changed=${(ev: CustomEvent<{ value: Partial<ChargeSpotCardConfig> }>) => this._update(ev.detail.value)}
      ></ha-form>

      <h3>${localize(this.hass, 'editor.sites')}</h3>
      <ha-sortable
        handle-selector=".handle"
        @item-moved=${(ev: CustomEvent<{ oldIndex: number; newIndex: number }>) =>
          this._moveSite(picked, ev.detail.oldIndex, ev.detail.newIndex)}
      >
        <div class="sites">${picked.map((site) => this._renderSite(sites, site, true))}</div>
      </ha-sortable>
      <div class="sites">${others.map((site) => this._renderSite(sites, site, false))}</div>

      ${missing.map(
        (entityId) =>
          html`<div class="missing">
            <span>${localize(this.hass, 'card.entity_not_found', { entity: entityId })}</span>
            <button
              class="labels-toggle"
              title=${localize(this.hass, 'editor.remove')}
              aria-label=${localize(this.hass, 'editor.remove')}
              @click=${() => this._removePoint(entityId)}
            >
              <ha-icon .icon=${'mdi:delete-outline'}></ha-icon>
            </button>
          </div>`,
      )}
    `;
  }

  static styles = css`
    ${unsafeCSS(styles)}
  `;
}

if (!customElements.get(EDITOR_ELEMENT_NAME)) {
  customElements.define(EDITOR_ELEMENT_NAME, ChargeSpotCardEditor);
}

/** The badge's editor: one entry per site instead of one per charging point. */
export class ChargeSpotBadgeEditor extends LitElement {
  @property({ attribute: false }) public hass!: HomeAssistant;
  @state() private _config!: ChargeSpotBadgeConfig;

  public setConfig(config: ChargeSpotBadgeConfig): void {
    this._config = config;
  }

  protected render(): TemplateResult | typeof nothing {
    if (!this.hass || !this._config) return nothing;
    const sites = knownSites(this.hass);
    // The badge stores one point of the site; any point of it selects the site.
    const site = sites.find((s) => s.points.some((p) => p.entityId === this._config.entity));
    const schema = [
      { name: 'nearest_free_from', selector: { entity: { domain: ['zone', 'person', 'device_tracker'] } } },
      // With a place to measure from, the badge picks the site itself.
      ...(this._config.nearest_free_from
        ? []
        : [
            {
              name: 'entity',
              required: true,
              selector: {
                select: {
                  mode: 'dropdown',
                  options: sites.map((s) => ({ value: s.points[0].entityId, label: siteLabel(this.hass, s) })),
                },
              },
            },
          ]),
      // Only for a fixed site: the nearest one changes.
      ...(this._config.nearest_free_from ? [] : [spacesField(site)]),
      { name: 'name', selector: { text: {} } },
      { name: 'show_name', selector: { boolean: {} } },
    ];
    return html`<ha-form
      .hass=${this.hass}
      .data=${{ show_name: true, ...this._config, entity: site?.points[0].entityId ?? this._config.entity }}
      .schema=${schema}
      .computeLabel=${(s: { name: string }) => localize(this.hass, `editor.badge.${s.name}`)}
      .computeHelper=${(s: { name: string }) =>
        s.name === 'spaces' ? localize(this.hass, 'editor.spaces_helper') : undefined}
      @value-changed=${(ev: CustomEvent<{ value: ChargeSpotBadgeConfig }>) => this._changed(ev.detail.value)}
    ></ha-form>`;
  }

  private _changed(value: ChargeSpotBadgeConfig): void {
    const config = { ...this._config, ...value };
    if (!config.name) delete config.name;
    if (config.show_name !== false) delete config.show_name;
    if (!config.spaces || config.nearest_free_from) delete config.spaces;
    if (!config.nearest_free_from) delete config.nearest_free_from;
    else delete config.entity;
    this._config = config;
    this.dispatchEvent(new CustomEvent('config-changed', { detail: { config }, bubbles: true, composed: true }));
  }
}

if (!customElements.get('chargespot-badge-editor')) {
  customElements.define('chargespot-badge-editor', ChargeSpotBadgeEditor);
}
