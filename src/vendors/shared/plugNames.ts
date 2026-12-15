import type { Connector } from '../../types.js';

// Plug names some integrations send instead of OCPI standards, matched by keyword:
// "CCS (Typ 2)" (EnBW), "CCS Combo 2 Plug (Cable Attached)", "Type J Swiss Standard" (ich-tanke-strom.ch),
// "Household" (ladestellen.at), "J1772" and "NACS" (ChargePoint). CCS before Type 2 and Combo 1 before Combo 2, as the longer names contain both.
const PLUG_NAMES: [RegExp, string][] = [
  [/CCS ?(Combo )?1|Combo 1/i, 'IEC_62196_T1_COMBO'],
  [/CCS|Combo/i, 'IEC_62196_T2_COMBO'],
  [/CHAdeMO/i, 'CHADEMO'],
  [/Typ(e)? ?1|J1772/i, 'IEC_62196_T1'],
  [/Typ(e)? ?2/i, 'IEC_62196_T2'],
  [/Schuko|Household|Haushalt/i, 'DOMESTIC_F'],
  [/Type J|Swiss Standard/i, 'DOMESTIC_J'],
  [/Tesla|NACS|J3400/i, 'TESLA'],
];
const DC_PLUGS = ['IEC_62196_T1_COMBO', 'IEC_62196_T2_COMBO', 'CHADEMO'];

/** A connector in the card's form from a plug name and the point's power in kW; an unknown name stays as it is. */
export function connectorFromName(name: unknown, kw: unknown): Connector {
  const standard = PLUG_NAMES.find(([pattern]) => pattern.test(String(name)))?.[1] ?? String(name);
  return {
    standard,
    power_type: DC_PLUGS.includes(standard) ? 'DC' : 'AC',
    max_power: typeof kw === 'number' ? kw : undefined,
  };
}
