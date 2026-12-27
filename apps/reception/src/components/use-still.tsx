import { useEffect, useState } from "react";

/** True if nothing should move, because the visitor pressed the button or their device already asked. */
export function useStill(calm: boolean): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const query = matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return calm || reduced;
}
