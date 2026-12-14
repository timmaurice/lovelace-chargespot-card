import { LitElement, TemplateResult, css, html, nothing, unsafeCSS } from 'lit';
import { property, state } from 'lit/decorators.js';
import { ChargeSpotCardConfig, HomeAssistant, LovelaceCardEditor } from './types.js';
import { localize } from './localize';
import styles from './styles/editor.styles.scss';
import { describePoint, evseId, groupStations, Station, SUPPORTED_PLATFORMS } from './chargespot-card';

const EDITOR_ELEMENT_NAME = 'chargespot-card-editor';

const MAP_PROVIDERS = ['google', 'apple', 'waze'] as const;

/** Every site the supported integrations know, from all their charging point sensors, under its default name. */
export function knownSites(hass: HomeAssistant): Station[] {
  const entityIds = Object.values(hass.entities ?? {})
    .filter((e) => SUPPORTED_PLATFORMS.includes(e.platform ?? '') && e.entity_id.startsWith('sensor.'))
    .map((e) => e.entity_id);
  return groupStations(hass, entityIds);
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

const settingsSchema = (hass: HomeAssistant) => [
  { name: 'title', selector: { text: {} } },
  { name: 'collapsed', selector: { boolean: {} } },
  { name: 'trend', selector: { boolean: {} } },
  {
    name: 'trend_hours',
    selector: { number: { min: 1, max: 168, step: 1, mode: 'box', unit_of_measurement: 'h' } },
  },
  {
    name: 'map_provider',
    selector: {
      select: {
        mode: 'dropdown',
        options: MAP_PROVIDERS.map((value) => ({ value, label: localize(hass, `editor.map_providers.${value}`) })),
      },
    },
  },
  { name: 'distance_from', selector: { entity: { domain: ['zone', 'person', 'device_tracker'] } } },
  { name: 'sort_by_distance', selector: { boolean: {} } },
  { name: 'only_free', selector: { boolean: {} } },
];

const pointsSchema = [
  {
    name: 'entities',
    selector: {
      entity: {
        multiple: true,
        reorder: true,
        filter: SUPPORTED_PLATFORMS.map((integration) => ({ integration, domain: 'sensor' })),
      },
    },
  },
];

const NAME_SCHEMA = [{ name: 'name', selector: { text: {} } }];

/** Text fields named by the entity id, so the form's data is the labels object itself. */
const labelSchema = (site: Station) => site.points.map((p) => ({ name: p.entityId, selector: { text: {} } }));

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
    if (!config.collapsed) delete config.collapsed;
    if (config.trend !== false) delete config.trend;
    if (!config.trend_hours || config.trend_hours === 24) delete config.trend_hours;
    if (!config.map_provider || config.map_provider === 'google') delete config.map_provider;
    if (!config.names || !Object.keys(config.names).length) delete config.names;
    if (!config.labels || !Object.keys(config.labels).length) delete config.labels;
    if (!config.distance_from) delete config.distance_from;
    if (!config.sort_by_distance) delete config.sort_by_distance;
    if (!config.only_free) delete config.only_free;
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

  private _rename(site: Station, name: string): void {
    const names = { ...this._config.names };
    if (name) names[site.key] = name;
    else delete names[site.key];
    this._update({ names });
  }

  private _toggleLabels(key: string): void {
    const open = new Set(this._labelsOpen);
    if (!open.delete(key)) open.add(key);
    this._labelsOpen = open;
  }

  private _relabel(site: Station, value: Record<string, string>): void {
    const labels = { ...this._config.labels };
    for (const { entityId } of site.points) {
      if (value[entityId]) labels[entityId] = value[entityId];
      else delete labels[entityId];
    }
    this._update({ labels });
  }

  private _pointLabel(entityId: string): string {
    const stateObj = this.hass.states[entityId];
    const id = stateObj && evseId(this.hass, entityId, stateObj);
    const plugs = stateObj && describePoint(stateObj, this.hass.language).label;
    return [id ?? entityId, plugs].filter(Boolean).join(' · ');
  }

  private _siteLabel(site: Station): string {
    const count = site.points.length;
    return `${site.name} (${localize(this.hass, count === 1 ? 'editor.point' : 'editor.points', { count })})`;
  }

  private _renderSite(sites: Station[], site: Station, picked: boolean): TemplateResult {
    return html`
      <div class="item">
        <div class="site">
          ${picked ? html`<ha-icon class="handle" .icon=${'mdi:drag'}></ha-icon>` : nothing}
          <ha-checkbox
            .checked=${picked}
            aria-label=${this._siteLabel(site)}
            @change=${(ev: Event) => this._toggleSite(sites, site, (ev.target as HTMLInputElement).checked)}
          ></ha-checkbox>
          ${
            picked
              ? html`<ha-form
                    class="name"
                    .hass=${this.hass}
                    .data=${{ name: this._config.names?.[site.key] ?? '' }}
                    .schema=${NAME_SCHEMA}
                    .computeLabel=${() => this._siteLabel(site)}
                    @value-changed=${(ev: CustomEvent<{ value: { name?: string } }>) =>
                      this._rename(site, ev.detail.value.name ?? '')}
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
                  >${this._siteLabel(site)}</span
                >`
          }
        </div>
        ${
          picked && this._labelsOpen.has(site.key)
            ? html`<ha-form
                class="points"
                .hass=${this.hass}
                .data=${Object.fromEntries(site.points.map((p) => [p.entityId, this._config.labels?.[p.entityId] ?? '']))}
                .schema=${labelSchema(site)}
                .computeLabel=${(s: { name: string }) => this._pointLabel(s.name)}
                @value-changed=${(ev: CustomEvent<{ value: Record<string, string> }>) => this._relabel(site, ev.detail.value)}
              ></ha-form>`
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
    return html`
      <ha-form
        .hass=${this.hass}
        .data=${{ map_provider: 'google', trend: true, trend_hours: 24, ...this._config }}
        .schema=${settingsSchema(this.hass)}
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

      <ha-expansion-panel outlined .header=${localize(this.hass, 'editor.single_points')}>
        <ha-form
          .hass=${this.hass}
          .data=${{ entities: this._config.entities ?? [] }}
          .schema=${pointsSchema}
          .computeLabel=${() => localize(this.hass, 'editor.entities')}
          @value-changed=${(ev: CustomEvent<{ value: { entities?: string[] } }>) =>
            this._update({ entities: ev.detail.value.entities ?? [] })}
        ></ha-form>
      </ha-expansion-panel>
    `;
  }

  static styles = css`
    ${unsafeCSS(styles)}
  `;
}

if (!customElements.get(EDITOR_ELEMENT_NAME)) {
  customElements.define(EDITOR_ELEMENT_NAME, ChargeSpotCardEditor);
}
