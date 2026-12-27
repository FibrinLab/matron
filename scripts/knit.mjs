// Knits the ward's Christmas jumper: apps/reception/public/knit.svg.
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// One letter is one stitch: r red, d dark red, w cream, g green, y gold.
const PATTERN = `
rrrrrrrrrrrrrrrrrrrrrrrr
wrrrwrrrwrrrwrrrwrrrwrrr
rwrwrwrwrwrwrwrwrwrwrwrw
rrwrrrwrrrwrrrwrrrwrrrwr
rrrrrrrrrrrrrrrrrrrrrrrr
gggggggggggggggggggggggg
gggggggggggggggggggggggg
gggggygggggggggwgggwgggg
gggggwgggggggggwwgwwgggg
ggggwwwggggggggggwgggggg
gggwwwwwgggggwwgwwwgwwgg
ggggwwwggggggggwwwwwgggg
gggwwwwwgggggwwgwwwgwwgg
ggwwwwwwwggggggggwgggggg
gggwwwwwgggggggwwgwwgggg
ggwwwwwwwggggggwgggwgggg
gwwwwwwwwwgggggggggggggg
gggggrgggggggggggggggggg
gggggrgggggggggggggggggg
gggggggggggggggggggggggg
gggggggggggggggggggggggg
rrrrrrrrrrrrrrrrrrrrrrrr
rrwrrrwrrrwrrrwrrrwrrrwr
rwrwrwrwrwrwrwrwrwrwrwrw
wrrrwrrrwrrrwrrrwrrrwrrr
rrrrrrrrrrrrrrrrrrrrrrrr
dddddddddddddddddddddddd
dydddydddydddydddydddydd
dddddddddddddddddddddddd
`.trim().split("\n");

const COLOURS = { r: "#b3152a", d: "#8d0f20", w: "#f4ead2", g: "#14532d", y: "#e8b923" };
const W = 12;
const H = 10;
const width = PATTERN[0].length * W;
const height = PATTERN.length * H;

// Each stitch is a V, made of two leaning loops.
const loops = (x, y) =>
  `M${x + 0.6} ${y}l5 5v7l-5-5zM${x + 11.4} ${y}l-5 5v7l5-5z`;
const paths = Object.entries(COLOURS).map(([key, colour]) => {
  const d = PATTERN.flatMap((row, r) =>
    [...row].flatMap((stitch, c) => {
      if (stitch !== key) return [];
      // The last row pokes out of the bottom, so it's drawn again at the top to make the tile seamless.
      return r === PATTERN.length - 1 ? [loops(c * W, r * H), loops(c * W, -H)] : [loops(c * W, r * H)];
    }),
  ).join("");
  return `<path fill="${colour}" d="${d}"/>`;
});
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><path fill="#4a0a14" d="M0 0h${width}v${height}H0z"/>${paths.join("")}</svg>\n`;
writeFileSync(fileURLToPath(new URL("../apps/reception/public/knit.svg", import.meta.url)), svg);
