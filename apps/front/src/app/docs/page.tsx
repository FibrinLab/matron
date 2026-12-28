import type { Metadata } from "next";
import { Docs } from "../../../../reception/src/components/docs.tsx";

export const metadata: Metadata = {
  title: "How Matron works - St Sprite's General Hospital",
  description: "What Matron does each night, how she proves she's put a patient back, what she isn't allowed to do, and who built her.",
};

export default function Page() {
  return <Docs />;
}
