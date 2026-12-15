import { chargecloud } from './chargecloud.js';
import { chargepoint } from './chargepoint.js';
import { enbw } from './enbw.js';
import { enbwChargestations } from './enbwChargestations.js';
import { ichTankeStrom } from './ichTankeStrom.js';
import { ladestellenAt } from './ladestellenAt.js';
import { publicEvChargers } from './publicEvChargers.js';

/**
 * The integrations the card reads, one file each. A new one: add its file and list it here.
 * Code several of them share lives in ./shared.
 */
export const VENDORS = [
  chargecloud,
  enbw,
  enbwChargestations,
  publicEvChargers,
  ichTankeStrom,
  ladestellenAt,
  chargepoint,
];
