import type { HassDevice, HassEntityRegistryDisplayEntry, HomeAssistant } from '../../types.js';

/** The device `entityId` belongs to, if it has one. */
export const deviceOf = (hass: HomeAssistant | undefined, entityId: string): HassDevice | undefined =>
  hass?.devices?.[hass.entities?.[entityId]?.device_id ?? ''];

/** The operator for integrations that give it as the device's manufacturer; the device name is only the address. */
export const manufacturer = (hass: HomeAssistant, entityId: string) => deviceOf(hass, entityId)?.manufacturer;

// Home Assistant hands over a new entity registry object whenever an entity changes, so one index per object holds.
const indexes = new WeakMap<object, Map<string, HassEntityRegistryDisplayEntry[]>>();

/** The entities on the same device as `entityId`, itself included; none when it has no device. */
export function siblings(hass: HomeAssistant, entityId: string): HassEntityRegistryDisplayEntry[] {
  const entities = hass.entities ?? {};
  let index = indexes.get(entities);
  if (!index) {
    index = new Map();
    for (const entry of Object.values(entities)) {
      if (!entry.device_id) continue;
      if (!index.has(entry.device_id)) index.set(entry.device_id, []);
      index.get(entry.device_id)!.push(entry);
    }
    indexes.set(entities, index);
  }
  return index.get(entities[entityId]?.device_id ?? '') ?? [];
}
