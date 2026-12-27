/** Metres of tinsel for a tree, allowing three metres for every metre of height. */
export function tinselFor(treeHeightMetres: number): number {
  if (!(treeHeightMetres > 0)) throw new RangeError("A tree must have some height");
  return treeHeightMetres * 3;
}

/** How many whole rolls to buy. */
export function rollsNeeded(metres: number, metresPerRoll: number): number {
  return Math.ceil(metres / metresPerRoll);
}
