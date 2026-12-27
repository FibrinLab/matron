import { connection } from "next/server";
import { readSnapshot } from "../lib/store.ts";

export default async function Page() {
  await connection();
  const board = readSnapshot();
  return (
    <main>
      <h1>St Sprite&apos;s General Hospital</h1>
      <p>{board ? `${board.beds.length} beds` : "The ward is being mopped."}</p>
    </main>
  );
}
