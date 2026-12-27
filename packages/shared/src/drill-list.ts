// Its own file, so that the page can show the list without loading everything that checks a report.

/**
 * Everything a visitor can prescribe. They send an ID from this list and
 * nothing else, so no visitor's words or code ever reach theatre.
 */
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
