"use client";

import type { BoardSnapshot } from "@matron/shared";
import { useEffect, useMemo, useRef, useState } from "react";
import { type Actor, type Layout, bedBoxes, drawScene, layoutFor, step, whereMatronBelongs } from "../lib/scene.ts";
import { sceneModel } from "../lib/scene-model.ts";
import { MATRON_A, MATRON_B } from "./pixels.tsx";

const FRAME_MS = 100;
const IDLE_TICKS = 90;

/** The night, acted out in pixels. Everything it shows is also written down further along the page. */
export function Hospital({ board, still }: { board: BoardSnapshot | null; still: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [layout, setLayout] = useState<Layout | null>(null);
  const model = useMemo(() => sceneModel(board), [board]);
  const now = useRef(model);
  now.current = model;

  useEffect(() => {
    const parent = canvas.current!.parentElement!;
    const measure = () => {
      // Whole pixels only: two screen pixels each on a phone, and three on a desk.
      const scale = parent.clientWidth < 900 ? 2 : 3;
      const width = Math.max(150, Math.floor(parent.clientWidth / scale));
      setLayout((before) => (before?.width === width ? before : layoutFor(width)));
    };
    const observer = new ResizeObserver(measure);
    observer.observe(parent);
    measure();
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const pen = canvas.current!.getContext("2d");
    if (!layout || !pen) return;
    const start = whereMatronBelongs(layout, now.current, 0);
    let actor: Actor = { ...start, left: false, walking: false };
    const draw = (tick: number) => drawScene(pen, layout, now.current, actor, [MATRON_A, MATRON_B], tick);
    if (still) return draw(0);

    let tick = 0;
    let last = 0;
    let frame = 0;
    let seen = true;
    const loop = (time: number) => {
      frame = requestAnimationFrame(loop);
      if (!seen || time - last < FRAME_MS) return;
      last = time;
      actor = step(actor, whereMatronBelongs(layout, now.current, Math.floor(tick / IDLE_TICKS)), layout);
      draw(tick++);
    };
    // Off the screen, it costs nothing.
    const observer = new IntersectionObserver(([entry]) => (seen = entry!.isIntersecting));
    observer.observe(canvas.current!);
    frame = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
    // A still picture has to be drawn again when the board changes. A moving one looks at `now`.
  }, [layout, still, still ? model : null]);

  return (
    <div className="cutaway">
      <canvas ref={canvas} width={layout?.width} height={layout?.height} role="img" aria-label={describe(board)} />
      {layout && <Doors layout={layout} model={model} />}
    </div>
  );
}

/** Shortcuts for a pointer. The taskbar has the same places for everybody else, so these stay out of the tab order. */
function Doors({ layout, model }: { layout: Layout; model: ReturnType<typeof sceneModel> }) {
  const { office } = layout.rooms;
  const doors = [
    ...bedBoxes(layout, model.patients).map((box) => ({ ...box, to: `#bed-${box.bed}`, title: `Bed ${box.bed}` })),
    { ...office, w: 26, h: 28, to: "#cupboard", title: "The drug cupboard" },
    { ...office, x: office.x + office.w - 18, w: 18, y: office.y + 32, h: 24, to: "#bleep", title: "Do not press" },
  ];
  // The page's policy allows no inline styles, so the hotspots are drawn as an image map would be.
  return (
    <svg className="doors" viewBox={`0 0 ${layout.width} ${layout.height}`} aria-hidden="true">
      {doors.map(({ x, y, w, h, to, title }) => (
        <a key={title} href={to} tabIndex={-1}>
          <title>{title}</title>
          <rect x={x} y={y} width={w} height={h} />
        </a>
      ))}
    </svg>
  );
}

function describe(board: BoardSnapshot | null): string {
  if (!board) return "A cutaway drawing of the hospital at night. The ward is empty and the mop is out.";
  const { matron, patients } = sceneModel(board);
  const place = { ward: "on the ward", theatre: "in theatre", office: "in her office, next to the kettle" }[matron.room];
  return `A cutaway drawing of the hospital at night, with ${patients.length} ${patients.length === 1 ? "bed" : "beds"}. Matron is ${place}.`;
}
