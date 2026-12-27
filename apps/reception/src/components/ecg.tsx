import type { PublicBed } from "@matron/shared";

const BEAT = 60;
const MID = 40;

/** One build, one heartbeat. */
const HEALTHY = [[10, 0], [15, -5], [20, 0], [25, 0], [28, 5], [32, -30], [36, 14], [39, 0], [46, 0], [51, -8], [56, 0], [60, 0]];
const FAILING = [
  [[4, -14], [9, 20], [15, -28], [21, 9], [26, -6], [32, 26], [38, -24], [45, 16], [51, -12], [60, 0]],
  [[5, 18], [11, -20], [16, 7], [22, -31], [29, 24], [35, -9], [41, 13], [48, -26], [54, 10], [60, 0]],
  [[3, -8], [10, 27], [17, -16], [24, 22], [30, -30], [37, 6], [43, -18], [50, 25], [56, -5], [60, 0]],
];

/** Drawn from real build history: steady for passes, erratic for failures, flat if there's nothing to go on. */
export function Ecg({ history }: { history: PublicBed["ecg"] }) {
  const beats = history.slice(-8);
  const width = Math.max(beats.length, 4) * BEAT;
  let path = `M0 ${MID}`;
  beats.forEach((result, beat) => {
    const shape = result === "passed" ? HEALTHY : FAILING[beat % FAILING.length]!;
    for (const [x, y] of shape) path += `L${beat * BEAT + x!} ${MID + y!}`;
  });
  path += `L${width} ${MID}`;
  const failed = beats.filter((result) => result === "failed").length;
  const label = beats.length === 0 ? "No build history" : `Last ${beats.length} builds: ${beats.length - failed} passed, ${failed} failed`;
  return (
    <figure className="ecg">
      <svg viewBox={`0 0 ${width} 80`} preserveAspectRatio="none" role="img" aria-label={label}>
        <path d={path} vectorEffect="non-scaling-stroke" />
      </svg>
      <span className="ecg-sweep" aria-hidden="true" />
      <figcaption>{label}</figcaption>
    </figure>
  );
}
