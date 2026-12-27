import type { Metadata } from "next";
import { connection } from "next/server";
import { Docs } from "../../components/docs.tsx";

export const metadata: Metadata = {
  title: "How Matron works - St Sprite's General Hospital",
  description: "What Matron does each night, how she proves she's put a patient back, what she isn't allowed to do, and who built her.",
};

export default async function Page() {
  // The security policy needs a new nonce for every request, so this can't be built ahead of time.
  await connection();
  return <Docs />;
}
