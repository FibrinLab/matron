import { equalShares } from "./share.ts";

/** What each guest pays towards a bill, in pence. */
export function splitBill(pence: number, guests: number): number[] {
  const shares = equalShares(pence, guests);
  return shares;
}
