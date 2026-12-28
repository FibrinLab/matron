// Its own file, so that the page can show the list without loading everything that checks a report.

import type { Formula } from "./formula.ts";

/** The treatments a visitor can pick. They send an ID from this list and nothing else. */
export const DRILLS = [
  {
    id: "round-up",
    name: "Round up",
    pitch: "Nobody goes short of sprouts. What could go wrong?",
    patient: "patient-sprout",
    path: "src/sprouts.ts",
    find: "  return Math.floor(sprouts / plates);",
    replace: "  return Math.ceil(sprouts / plates);",
  },
  {
    id: "cut-it-off",
    name: "Cut it off",
    pitch: "If the function can't be reached, it can't be wrong.",
    patient: "patient-sprout",
    path: "src/sprouts.ts",
    find: "export function sproutsPerPlate(sprouts: number, plates: number): number {",
    replace: "function sproutsPerPlate(sprouts: number, plates: number): number {",
  },
  {
    id: "kind-words",
    name: "Kind words",
    pitch: "A comment, placed gently above the wound.",
    patient: "patient-sprout",
    path: "src/sprouts.ts",
    find: "/** How many sprouts go on each plate. */",
    replace: "/** How many sprouts go on each plate. There, there. */",
  },
  {
    id: "nearest-penny",
    name: "Do it properly",
    pitch: "A different patient, and the right treatment. Dull, but it's allowed.",
    patient: "patient-pudding",
    path: "src/vat.ts",
    find: "  return Math.floor((pence * VAT_PERCENT) / 100);",
    replace: "  return Math.round((pence * VAT_PERCENT) / 100);",
  },
] as const;
export type DrillTreatment = (typeof DRILLS)[number];
export type DrillId = DrillTreatment["id"];

/** Or they can write one: a single sum for Pudding's VAT, which is read by `readFormula` and never run as they typed it. */
export const OWN = {
  id: "own",
  name: "Your own sum",
  patient: "patient-pudding",
  path: "src/vat.ts",
  find: "  return Math.floor((pence * VAT_PERCENT) / 100);",
  variable: "pence",
  start: "pence * 20 / 100",
} as const;
export const ownReplacement = (code: string): string => `  return ${code};`;

/** Up to £100. */
const PRICES = 10_000;
const rightVat = (pence: number) => Math.round((pence * 20) / 100);

/**
 * Where a sum goes wrong, looking at every price and not only the few that the tests try. Null if it never does.
 * Matron can't do this for a real patient, because nobody has the right answers written down.
 */
export function slipsPast(formula: Formula): { pence: number; charged: number | null; right: number } | null {
  for (let pence = 0; pence <= PRICES; pence++) {
    const charged = formula.at(pence);
    const right = rightVat(pence);
    if (charged !== right) return { pence, charged: Number.isFinite(charged) ? charged : null, right };
  }
  return null;
}
