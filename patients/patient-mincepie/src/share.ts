/** Equal whole shares. Whatever doesn't divide is left over. */
export function equalShares(total: number, people: number): number[] {
  if (people < 1) throw new RangeError("Somebody has to come to the party");
  return Array.from({ length: people }, () => Math.floor(total / people));
}
