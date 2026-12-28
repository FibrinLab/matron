import { equalShares } from "./share.ts";

/** How many mince pies go on each plate. */
export function piesPerPlate(pies: number, guests: number): number[] {
  return equalShares(pies, guests);
}

/** Pies that can't be shared equally are left out for Father Christmas. */
export function piesForFatherChristmas(pies: number, guests: number): number {
  return pies - piesPerPlate(pies, guests).reduce((sum, plate) => sum + plate, 0);
}
