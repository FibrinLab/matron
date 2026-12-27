// Pixel art, drawn from strings. One character is one pixel, and a space is nothing.

const PALETTE: Record<string, string> = {
  k: "#1a1a1a", s: "#f2c79b", h: "#8f8f99", n: "#1c2f6b", N: "#14224f", w: "#ffffff", e: "#d9dee8", r: "#d3122e",
  g: "#1f8a3b", G: "#0f5f27", y: "#ffd23e", b: "#7a4a1e", p: "#e58f8f", o: "#ff8a1f",
};

export function Pixels({ art, title, className }: { art: string[]; title?: string; className?: string }) {
  const width = Math.max(...art.map((row) => row.length));
  const byColour = new Map<string, string>();
  art.forEach((row, y) => {
    for (const match of row.matchAll(/(\S)\1*/g)) {
      const key = match[1]!;
      byColour.set(key, `${byColour.get(key) ?? ""}M${match.index} ${y}h${match[0].length}v1h-${match[0].length}z`);
    }
  });
  return (
    <svg
      className={`pixels ${className ?? ""}`}
      viewBox={`0 0 ${width} ${art.length}`}
      shapeRendering="crispEdges"
      {...(title ? { role: "img", "aria-label": title } : { "aria-hidden": true })}
    >
      {[...byColour].map(([key, d]) => (
        <path key={key} fill={PALETTE[key]} d={d} />
      ))}
    </svg>
  );
}

const MATRON_TOP = [
  "     wwwwww     ",
  "    wwwgrgww    ",
  "    wwwwwwww    ",
  "  hhhhhhhhhhhh  ",
  "  hhssssssssh   ",
  "  hhsskssksss   ",
  "   hssssssss    ",
  "   hsspssspss   ",
  "    sssrrsss    ",
  "     ssssss     ",
  "    nnwwwwnn    ",
  "  nnnnwwwwnnnn  ",
  " nnnnwwwwwwnnnn ",
  " nn nwwwwwwn nn ",
  " nn nwwrwwwn nn ",
  " snnnwwwwwwnnns ",
  "    kkkkykkk    ",
  "    nwwwwwwn    ",
  "   nnwwwwwwnn   ",
  "   nnweeeewnn   ",
  "   nnwwwwwwnn   ",
  "  nnnwwwwwwnnn  ",
  "  NNNNNNNNNNNN  ",
];
export const MATRON_A = [...MATRON_TOP, "     ss  ss     ", "     kk  kk     ", "    kkk  kkk    "];
export const MATRON_B = [...MATRON_TOP, "     ss ss      ", "     kkkkk      ", "    kkkkkkk     "];

export const MATRON_FACE = MATRON_TOP.slice(0, 13);

export const TREE = [
  "     y     ",
  "    yyy    ",
  "     g     ",
  "    gGg    ",
  "   grgGg   ",
  "    gGg    ",
  "   gGgyg   ",
  "  gogGggG  ",
  "   gGggG   ",
  "  gGgrgGg  ",
  " gygGggGog ",
  "gGggGgGggGg",
  "    bbb    ",
  "    bbb    ",
];
