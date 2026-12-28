// Three theatres, three treatments, one patient (spec section 11). Its own file, so the page can show the list without loading what checks a report.

export const LETTERS = ["A", "B", "C"] as const;
export type Letter = (typeof LETTERS)[number];

/** Three ways to go about the same problem. None of them may touch tests, dependencies or lockfiles, because Matron never does. */
export const APPROACHES: Record<Letter, { name: string; brief: string }> = {
  A: { name: "Smallest cut", brief: "Change as few lines as you possibly can, as close as you can to where the failure shows." },
  B: { name: "Do it again, properly", brief: "Write the faulty function again with a different method, keeping its name, its parameters and everything else it promises." },
  C: { name: "Go upstream", brief: "Follow the problem back to the code that the failing function depends on, and repair it there." },
};

export interface TrioTreatment {
  letter: Letter;
  diagnosis: string;
  path: string;
  find: string;
  replace: string;
}

/** What a visitor sets going. It's the same patient and the same three treatments every time, and the results are worked out afresh. */
export const TRIO = {
  patient: "patient-mincepie",
  name: "Mincepie",
  complaint: "Mincepie splits the bill for a party. When it doesn't divide, a few pence go missing.",
  /** Who wrote the treatments. The page says so. */
  author: "us" as "us" | "Claude",
  treatments: [
    {
      letter: "A",
      diagnosis: "The odd pennies are lost. Put them all on the first guest.",
      path: "src/bill.ts",
      find: "  return shares;",
      replace: "  shares[0]! += pence - guests * shares[0]!;\n  return shares;",
    },
    {
      letter: "B",
      diagnosis: "The odd pennies are lost. Hand them out one at a time.",
      path: "src/bill.ts",
      find: "  return shares;",
      replace: "  const odd = pence - guests * shares[0]!;\n  return shares.map((share, guest) => (guest < odd ? share + 1 : share));",
    },
    {
      letter: "C",
      diagnosis: "The sharing itself drops the remainder. Share out everything, for everybody who uses it.",
      path: "src/share.ts",
      find: "  return Array.from({ length: people }, () => Math.floor(total / people));",
      replace: "  return Array.from({ length: people }, (_, person) => Math.floor((total + person) / people));",
    },
  ] satisfies TrioTreatment[],
};
