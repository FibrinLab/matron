// The pixels for the cutaway hospital. One character is one pixel, and a space is nothing.
import type { Mood } from "./scene-model.ts";

export const PALETTE: Record<string, string> = {
  k: "#15122b", s: "#f2c79b", h: "#8f8f99", n: "#2a4494", N: "#1c2f6b", w: "#ffffff", e: "#cfd6e6", r: "#e0213c",
  g: "#2ba84a", G: "#157235", l: "#8fdc5a", y: "#ffd23e", Y: "#e0a21a", b: "#7a4a1e", B: "#5a3212", p: "#ef8f9c", o: "#ff8a1f", c: "#d9a066", C: "#b57c42", m: "#5d5790",
};

/** Heads are all 13 wide and 12 high, and share one place for a face. */
export const HEADS: Record<string, string[]> = {
  pudding: [
    "     grrg    ",
    "    wggggw   ",
    "   wwwwwwww  ",
    "  wwwwwwwwww ",
    "  wwbwwwwbww ",
    " bbbbbwwbbbbb",
    " bbbbbbbbbbbb",
    " bbbbbbbbbbBb",
    " bbbbbbbbbBBb",
    "  bbbbbbbBBb ",
    "   bbbbbBBb  ",
    "     bbbb    ",
  ],
  sprout: [
    "   GGgggGG   ",
    "  GglllglgG  ",
    " GgllgglllgG ",
    " GllglllgllG ",
    "GglllllllllgG",
    "GllllllllllgG",
    "GllllllllllgG",
    "GgllllllllggG",
    " GlllllllllG ",
    " GgllllllggG ",
    "  GggllggGG  ",
    "    GyyG     ",
  ],
  tinsel: [
    "      y      ",
    "  y  yyy  y  ",
    "   YyyyyyY   ",
    "  yyyyyyyyy  ",
    " yyyyyyyyyyy ",
    " YyyyyyyyyyY ",
    "yyyyyyyyyyyyy",
    " YyyyyyyyyyY ",
    " yyyyyyyyyyy ",
    "  yyyyyyyyy  ",
    "   YyYyYyY   ",
    "  Y   Y   Y  ",
  ],
  mincepie: [
    "      y      ",
    "    yyyyy    ",
    "   wcyyycw   ",
    "  ccwcccwcc  ",
    " ccccccccccc ",
    "ccccccccccccC",
    "CcCcCcCcCcCcC",
    " cccccccccccC",
    " cccccccccCC ",
    " Yccccccccc  ",
    "  YcccccccY  ",
    "   YYYYYYY   ",
  ],
  // Any other repo is a cardboard box.
  parcel: [
    "             ",
    " CCCCCCCCCCC ",
    " CccccwcccccC",
    " CccccwccccCC",
    " CcccccccccCC",
    " CcccccccccCC",
    " CcccccccccCC",
    " CcccccccccCC",
    " CcccccccccCC",
    " CcccccccccCC",
    " CCCCCCCCCCC ",
    "             ",
  ],
};

/** Laid over a head from its fifth row. A dot in a face is a pixel left alone. */
export const FACES: Record<Mood, string[]> = {
  asleep: ["             ", "   kk   kk   ", "             ", "     kk      "],
  waiting: ["   ww   ww   ", "   kw   kw   ", "             ", "     kkk     "],
  poorly: ["   k     k   ", "    k   k    ", "   k     k   ", "    kpkpk    "],
  mended: ["   kk   kk   ", "   kk   kk   ", "    k   k    ", "     kkk     "],
  plastered: ["   kk  wpwpw ", "   kk   kk   ", "             ", "     kkkk    "],
  unseen: ["             ", "   kkkkkkk   ", "   kkkkkkk   ", "      k      "],
};

/** Three doctors. Only the hats agree. */
export const SURGEONS: Record<string, string[]> = Object.fromEntries(
  [["A", "g"], ["B", "n"], ["C", "p"]].map(([letter, scrubs]) => [
    letter,
    ["  ###  ", " ##### ", " sssss ", " sksks ", " wwwww ", "  www  ", " ##### ", "#######", "#######", "s#####s", " ##### ", " ##### ", " ##### ", "  # #  ", "  k k  "].map((row) => row.replaceAll("#", scrubs!)),
  ]),
);
export const TICK = ["      g", "     gg", "g   gg ", "gg gg  ", " ggg   ", "  g    "];
export const CROSS = ["rr   rr", " rr rr ", "  rrr  ", "  rrr  ", " rr rr ", "rr   rr"];
export const BIG: Record<string, string[]> = {
  A: [" ### ", "#   #", "#####", "#   #", "#   #"],
  B: ["#### ", "#   #", "#### ", "#   #", "#### "],
  C: [" ####", "#    ", "#    ", "#    ", " ####"],
};

export const CAT = ["m    m      ", "mmmmmm      ", "mymymm     m", "mmmmmmmmm  m", " mmmmmmmmmm ", " mmmmmmmmm  ", " mm mm mmm  "];
export const RAT = ["     hh ", " hhhhhhh", "hhhhhhk ", "  h  h  "];
/** Last inspected 1998. The inspector has not been seen since. */
export const INSPECTOR = [
  "  bbbbbb  ",
  "bbbbbbbbbb",
  "  wwwwww  ",
  "  wkwwkw  ",
  "  wwwwww  ",
  "   wkwk   ",
  "    ww    ",
  "  wwwwww  ",
  " w kwwk wc",
  " w wwww cc",
  "  w kk  cc",
  "   wwwwww ",
  "   w    w ",
];
export const DIGITS: Record<string, string[]> = {
  "0": ["###", "# #", "# #", "# #", "###"], "1": [" # ", "## ", " # ", " # ", "###"], "2": ["###", "  #", "###", "#  ", "###"],
  "3": ["###", "  #", " ##", "  #", "###"], "4": ["# #", "# #", "###", "  #", "  #"], "5": ["###", "#  ", "###", "  #", "###"],
  "6": ["###", "#  ", "###", "# #", "###"], "7": ["###", "  #", " # ", " # ", " # "], "8": ["###", "# #", "###", "# #", "###"],
  "9": ["###", "# #", "###", "  #", "###"], "?": ["###", "  #", " ##", "   ", " # "], "-": ["   ", "   ", "###", "   ", "   "], z: ["####", "  # ", " #  ", "####"],
};
