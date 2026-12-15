import type { Vendor } from '../types.js';

/**
 * chargecloud (functionpointer/home-assistant-chargecloud-integration): one sensor per EVSE, the OCPI status
 * as state and the card's own `connectors` form, so only the site names need tidying.
 */
export const chargecloud: Vendor = {
  platform: 'chargecloud',
  // "[LIS-K] Auerstraße 23" → "Auerstraße 23", "Breda |Backer en Ruebweg 2" → "Breda · Backer en Ruebweg 2".
  siteName: (name) => name.replace(/^\[[^\]]*\]\s*/, '').replace(/\s*\|\s*/g, ' · '),
};
