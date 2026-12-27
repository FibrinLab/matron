import { connection } from "next/server";
import { Ward } from "../components/ward.tsx";
import { countVisitor, readSnapshot } from "../lib/store.ts";

export default async function Page() {
  await connection();
  return <Ward initial={readSnapshot()} visitor={countVisitor()} />;
}
