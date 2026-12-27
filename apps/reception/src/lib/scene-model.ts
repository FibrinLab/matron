// What the cutaway hospital acts out. Everything here comes from the board, so the picture can't say something the words don't.
import type { BoardBed, BoardSnapshot, PublicBed } from "@matron/shared";

/** How a patient looks, which is about tonight as well as the score. */
export type Mood = "asleep" | "waiting" | "poorly" | "mended" | "plastered" | "unseen";
export type ScenePatient = {
  bed: number;
  /** Null when the curtains are drawn. */
  who: { name: string; mood: Mood; total: number | null; monitored: boolean } | null;
  /** The bed is empty because its patient is on the table. */
  away: boolean;
};
export type SceneModel = {
  patients: ScenePatient[];
  light: BoardSnapshot["theatre"]["light"];
  /** Who is on the table. */
  onTable: ScenePatient | null;
  matron: { room: "ward" | "theatre" | "office"; bed: number | null };
};

export const patientName = (repo: string): string => repo.split("/")[1]!.replace(/^patient-/, "");

function mood({ operation, status }: PublicBed): Mood {
  if (operation?.outcome === "RECOVERED") return "mended";
  if (operation?.outcome === "REVERSED") return "plastered";
  if (status === "obs overdue") return "unseen";
  if (status === "waiting") return "waiting";
  return status === "stable" ? "asleep" : "poorly";
}

export function sceneModel(board: BoardSnapshot | null): SceneModel {
  if (!board) return { patients: [], light: "VACANT", onTable: null, matron: { room: "office", bed: null } };
  const show = (bed: BoardBed): ScenePatient => ({
    bed: bed.bed,
    who: bed.private ? null : { name: patientName(bed.repo), mood: mood(bed), total: bed.total, monitored: bed.monitored },
    away: bed.bed === board.theatre.bed,
  });
  const patients = board.beds.map(show);
  const onTable = patients.find(({ away }) => away) ?? null;
  const rounding = board.round?.status === "running";
  // On her round she stands by whoever she hasn't seen yet. Between operations she stands by the next one who needs her.
  const next = board.beds.find(({ status }) => status === "waiting") ?? board.beds.find((bed) => !bed.private && !bed.operation && mood(bed) === "poorly");
  return {
    patients,
    light: board.theatre.light,
    onTable,
    matron: onTable ? { room: "theatre", bed: null } : rounding ? { room: "ward", bed: next?.bed ?? null } : { room: "office", bed: null },
  };
}
