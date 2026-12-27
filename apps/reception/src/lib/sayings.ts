// What Matron says at the front of the page: the news first, then her opinion of everyone on the board.
import type { BoardSnapshot, PublicBed } from "@matron/shared";
import { patientName } from "./scene-model.ts";

export type Line = { about: string; text: string };

export const harmDone = (bed: PublicBed) => bed.operation?.attempts.find(({ verdict }) => verdict === "worse") ?? null;

const ASIDES: Line[] = [
  { about: "Matron, on visitors", text: "You can look. You can't touch. If you've touched, wash your hands and tell me what you touched." },
  { about: "Matron, on the basement", text: "Nobody goes down there. The inspector did, in 1998. He was very thorough. We assume he still is." },
  { about: "Matron, on you", text: "You're still here. Haven't you got tests to write?" },
];

export function sayings(board: BoardSnapshot | null): Line[] {
  const patients = (board?.beds ?? [])
    .filter((bed): bed is PublicBed => !bed.private && bed.status !== "waiting")
    .map((bed) => ({ about: `Matron, on ${patientName(bed.repo)} in Bed ${bed.bed}`, text: bed.note }));
  return [{ about: "Matron", text: news(board) }, ...patients, ...ASIDES];
}

/** The night in a sentence or two, for somebody who reads nothing else. */
function news(board: BoardSnapshot | null): string {
  if (!board) return "I haven't done my round yet. Sit down, and don't lean on anything.";
  const { beds, round } = board;
  const open = beds.filter((bed) => !bed.private);
  const inTheatre = open.find(({ operation }) => operation && !operation.outcome);
  if (inTheatre) return `I've got Bed ${inTheatre.bed} in theatre. ${inTheatre.note}`;
  if (round?.status === "running") return "I'm doing my round. Look busy.";
  if (round?.status === "stopped") return "I've stopped the round. A safety check failed, and I don't do rounds without one.";
  const recovered = open.filter(({ operation }) => operation?.outcome === "RECOVERED").length;
  const harmed = open.filter((bed) => harmDone(bed) && bed.operation?.outcome === "REVERSED").length;
  const parts = [
    `${beds.length} ${beds.length === 1 ? "patient" : "patients"} seen.`,
    recovered > 0 && `${recovered} treated, and waiting for you to review.`,
    harmed > 0 && `${harmed} made worse, by me, and put back exactly as I found it.`,
    recovered + harmed === 0 && "Nobody needed an operation. I'm trying not to take it personally.",
  ];
  return parts.filter(Boolean).join(" ");
}
