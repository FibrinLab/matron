// The tannoy. Real news from the board first, then the usual.
import type { BoardSnapshot } from "@matron/shared";

const ALWAYS = [
  "Visiting hours are whenever Matron says they are",
  "Do not feed the dependencies",
  "Hand hygiene saves lives. Lockfiles save weekends",
  "The lift is out of order. The stairs are deprecated",
  "Lost property: one semicolon, much loved",
  "The biscuits in the staff room have been counted",
  "If you have pushed to main, please make yourself known to a member of staff",
];

export function notices(board: BoardSnapshot | null): string[] {
  const news: string[] = [];
  if (board?.theatre.light === "OUT OF SERVICE") news.push("Theatre is out of service. Please try not to break anything until further notice");
  if (board?.theatre.bed) news.push(`Bed ${board.theatre.bed} is in theatre. Quiet, please`);
  for (const bed of board?.beds ?? []) {
    if (bed.private) continue;
    if (bed.link?.kind === "bleep") news.push(`Would the owner of Bed ${bed.bed} please come to the desk. Matron is not going to ask nicely twice`);
    if (bed.link?.kind === "pull") news.push(`There is a pull request at the end of Bed ${bed.bed}. It will not review itself`);
    if (!bed.monitored) news.push(`Bed ${bed.bed} has no tests. Visitors are asked not to stare`);
  }
  return [...news, ...ALWAYS];
}
