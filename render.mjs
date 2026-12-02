// render.mjs — builds entry.png (1024x1024) from authored SVG code and
// rasterizes it with the local headless Chromium. Every pixel comes from the
// SVG built below; no pre-made images are used.
//
// The picture presents the entrant's SYMPHONY Prelude "Your Melody" section
// as a concert programme: the eight notes drawn as staff notation at their
// true pitches and rhythms, the note names set large beneath, and the
// Melody No. prominent — in SYMPHONY's midnight-navy-and-gold identity
// (palette and card styling taken from symphony-opus.pages.dev/style.css).
import { writeFileSync, existsSync, statSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const dir = dirname(fileURLToPath(import.meta.url));
const CHROME =
  process.env.CHROME ||
  "/home/hatch/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome";

// ---------------------------------------------------------------------------
// Entrant data. MELODY_NO is the Prelude Pass tokenId shown as "Melody No.".
// >>> SWAP THIS ONE LINE when the real number lands: const MELODY_NO = "1234";
// ---------------------------------------------------------------------------
const MELODY_NO = "0000";

// The entrant's eight notes (C major pentatonic, derived from the wallet
// address by the public Open Score recipe). step = diatonic steps above C4,
// so staff placement is exact: E4 (bottom line) is step 2.
const NOTES = [
  { name: "G5", step: 11, beats: 0.5 },
  { name: "G5", step: 11, beats: 0.5 },
  { name: "A4", step: 5, beats: 1 },
  { name: "C4", step: 0, beats: 1 },
  { name: "G4", step: 4, beats: 0.5 },
  { name: "C5", step: 7, beats: 0.5 },
  { name: "E5", step: 9, beats: 1 },
  { name: "G4", step: 4, beats: 0.5 },
];

// Site palette (style.css :root).
const C = {
  bg: "#0a1128",
  bg2: "#0e1a3d",
  card: "#111c42",
  line: "#2a3a6e",
  gold: "#d4af37",
  gold2: "#f0d47a",
  text: "#eef1ff",
  muted: "#a9b4d8",
};

// ---- staff geometry -------------------------------------------------------
const STAFF_LEFT = 140;
const STAFF_RIGHT = 884;
const STAFF_TOP = 430; // F5 line
const SPACE = 26; // distance between staff lines
const HALF = SPACE / 2; // one diatonic step
const BOTTOM_LINE = STAFF_TOP + 4 * SPACE; // E4 line, y = 534
const yForStep = (step) => BOTTOM_LINE - (step - 2) * HALF;

const NOTES_X0 = 222;
const TOTAL_BEATS = NOTES.reduce((s, n) => s + n.beats, 0); // 5.5
const UNIT = (855 - NOTES_X0) / TOTAL_BEATS; // px per beat

let cum = 0;
for (const n of NOTES) {
  n.cx = NOTES_X0 + (cum + n.beats / 2) * UNIT;
  n.cy = yForStep(n.step);
  n.down = n.step >= 7; // stems down from the middle line up
  cum += n.beats;
}

const STEM_LEN = 94;
const stemX = (n) => (n.down ? n.cx - 12.2 : n.cx + 12.2);
const stemEndY = (n) => (n.down ? n.cy + STEM_LEN : n.cy - STEM_LEN);

function noteHead(n) {
  const peak = n.step >= 11; // the two G5s glow like the site's peak notes
  const glow = peak
    ? `<ellipse cx="${n.cx}" cy="${n.cy}" rx="17" ry="12.5" fill="${C.gold2}" opacity="0.5" filter="url(#glow)" transform="rotate(-16 ${n.cx} ${n.cy})"/>`
    : "";
  return `${glow}<ellipse cx="${n.cx}" cy="${n.cy}" rx="13.5" ry="9.8" fill="${peak ? C.gold2 : C.gold}" transform="rotate(-16 ${n.cx} ${n.cy})"/>`;
}

function stem(n) {
  const x = stemX(n);
  const y1 = n.down ? n.cy + 3 : n.cy - 3;
  return `<line x1="${x}" y1="${y1}" x2="${x}" y2="${stemEndY(n)}" stroke="${C.gold}" stroke-width="3.2"/>`;
}

// Single flag for an unbeamed eighth note.
function flag(n) {
  const x = stemX(n);
  const y = stemEndY(n);
  if (!n.down) {
    return `<path d="M ${x} ${y} C ${x + 5} ${y + 2} ${x + 27} ${y + 9} ${x + 29} ${y + 23} C ${x + 30} ${y + 35} ${x + 20} ${y + 46} ${x + 5} ${y + 52} C ${x + 16} ${y + 37} ${x + 12} ${y + 22} ${x} ${y + 15} Z" fill="${C.gold}"/>`;
  }
  return `<path d="M ${x} ${y} C ${x + 5} ${y - 2} ${x + 27} ${y - 9} ${x + 29} ${y - 23} C ${x + 30} ${y - 35} ${x + 20} ${y - 46} ${x + 5} ${y - 52} C ${x + 16} ${y - 37} ${x + 12} ${y - 22} ${x} ${y - 15} Z" fill="${C.gold}"/>`;
}

// Beam joining two adjacent eighth notes that share a stem direction.
function beam(a, b) {
  const xa = stemX(a);
  const xb = stemX(b) + 3.2;
  const ya = stemEndY(a);
  const yb = stemEndY(b);
  const t = a.down ? -9 : 9; // beam thickness toward the note heads
  return `<path d="M ${xa} ${ya} L ${xb} ${yb} L ${xb} ${yb + t} L ${xa} ${ya + t} Z" fill="${C.gold}"/>`;
}

function ledgerLines(n) {
  let out = "";
  // Ledger lines sit on line positions (even steps) outside the staff.
  for (let s = -2; s <= 14; s += 2) {
    if (s >= 2 && s <= 10) continue; // inside the staff
    const between = n.step < 2 ? s >= n.step && s < 2 : s <= n.step && s > 10;
    if (!between) continue;
    const y = yForStep(s);
    out += `<line x1="${n.cx - 25}" y1="${y}" x2="${n.cx + 25}" y2="${y}" stroke="${C.gold}" stroke-opacity="0.85" stroke-width="2.4"/>`;
  }
  return out;
}

const staffLines = [0, 1, 2, 3, 4]
  .map(
    (i) =>
      `<line x1="${STAFF_LEFT}" y1="${STAFF_TOP + i * SPACE}" x2="${STAFF_RIGHT}" y2="${STAFF_TOP + i * SPACE}" stroke="${C.gold}" stroke-opacity="0.45" stroke-width="1.6"/>`
  )
  .join("\n    ");

const beamed = new Set();
let beams = "";
for (let i = 0; i + 1 < NOTES.length; i++) {
  const a = NOTES[i];
  const b = NOTES[i + 1];
  if (a.beats === 0.5 && b.beats === 0.5 && a.down === b.down) {
    beams += beam(a, b);
    beamed.add(i);
    beamed.add(i + 1);
    i++; // consume the pair
  }
}

const noteArt = NOTES.map(
  (n, i) =>
    ledgerLines(n) +
    stem(n) +
    (n.beats === 0.5 && !beamed.has(i) ? flag(n) : "") +
    noteHead(n)
).join("\n    ");

const noteNames = NOTES.map(
  (n) =>
    `<text x="${n.cx}" y="664" text-anchor="middle" font-family="'Noto Sans', sans-serif" font-size="36" font-weight="700" fill="${C.gold2}">${n.name}</text>`
).join("\n    ");

const durationBars = NOTES.map((n) => {
  const w = n.beats * UNIT * 0.62;
  return `<rect x="${n.cx - w / 2}" y="678" width="${w}" height="5" rx="2.5" fill="${C.gold}" opacity="0.5"/>`;
}).join("\n    ");

// ---- the programme --------------------------------------------------------
const SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
  <defs>
    <linearGradient id="bgGrad" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${C.bg2}"/>
      <stop offset="35%" stop-color="${C.bg}"/>
      <stop offset="100%" stop-color="#060b20"/>
    </linearGradient>
    <radialGradient id="glowTop" cx="50%" cy="0%" r="65%">
      <stop offset="0%" stop-color="#26408c" stop-opacity="0.55"/>
      <stop offset="62%" stop-color="#26408c" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="goldGrad" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#f7e08a"/>
      <stop offset="55%" stop-color="${C.gold}"/>
      <stop offset="100%" stop-color="#a37f1d"/>
    </linearGradient>
    <linearGradient id="barGrad" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="${C.gold}"/>
      <stop offset="100%" stop-color="${C.gold}" stop-opacity="0"/>
    </linearGradient>
    <linearGradient id="hairGrad" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="${C.gold}" stop-opacity="0"/>
      <stop offset="50%" stop-color="${C.gold2}" stop-opacity="0.9"/>
      <stop offset="100%" stop-color="${C.gold}" stop-opacity="0"/>
    </linearGradient>
    <linearGradient id="btnGrad" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${C.gold2}"/>
      <stop offset="100%" stop-color="${C.gold}"/>
    </linearGradient>
    <filter id="cardShadow" x="-10%" y="-10%" width="120%" height="130%">
      <feDropShadow dx="0" dy="12" stdDeviation="16" flood-color="#000000" flood-opacity="0.45"/>
    </filter>
    <filter id="glow" x="-60%" y="-60%" width="220%" height="220%">
      <feGaussianBlur stdDeviation="6"/>
    </filter>
  </defs>

  <!-- hall backdrop -->
  <rect width="1024" height="1024" fill="url(#bgGrad)"/>
  <rect width="1024" height="1024" fill="url(#glowTop)"/>

  <!-- programme frame -->
  <rect x="28" y="28" width="968" height="968" fill="none" stroke="${C.gold}" stroke-opacity="0.55" stroke-width="1.5"/>
  <rect x="40" y="40" width="944" height="944" fill="none" stroke="${C.gold}" stroke-opacity="0.22" stroke-width="1"/>

  <!-- masthead -->
  <text x="515" y="112" text-anchor="middle" font-family="'Noto Sans', sans-serif" font-size="19" letter-spacing="6" fill="${C.muted}">PRELUDE · RHAPSODY No. 1</text>
  <text x="520" y="196" text-anchor="middle" font-family="'Noto Serif', serif" font-size="86" font-weight="700" letter-spacing="16" fill="url(#goldGrad)">SYMPHONY</text>
  <line x1="392" y1="228" x2="632" y2="228" stroke="${C.gold}" stroke-opacity="0.5" stroke-width="1.2"/>
  <rect x="505" y="221" width="14" height="14" fill="${C.gold}" transform="rotate(45 512 228)"/>

  <!-- the Your Melody card -->
  <rect x="92" y="262" width="840" height="610" rx="18" fill="${C.card}" stroke="${C.gold}" stroke-opacity="0.55" stroke-width="1.5" filter="url(#cardShadow)"/>
  <rect x="110" y="262" width="804" height="2" fill="url(#hairGrad)"/>

  <text x="140" y="338" font-family="'Noto Serif', serif" font-size="46" font-weight="600" fill="${C.gold2}">Your Melody</text>
  <rect x="140" y="354" width="64" height="3" rx="1.5" fill="url(#barGrad)"/>
  <rect x="756" y="300" width="128" height="34" rx="17" fill="none" stroke="${C.gold}" stroke-width="1.2"/>
  <text x="820" y="322" text-anchor="middle" font-family="'Noto Sans', sans-serif" font-size="14" letter-spacing="2" fill="${C.gold2}">EIGHT NOTES</text>

  <!-- tempo: 1 beat = 0.45 s -->
  <ellipse cx="318" cy="390" rx="6.5" ry="4.8" fill="${C.gold}" transform="rotate(-16 318 390)"/>
  <line x1="324" y1="389" x2="324" y2="358" stroke="${C.gold}" stroke-width="2.4"/>
  <text x="336" y="396" font-family="'Noto Sans', sans-serif" font-size="21" fill="${C.muted}">= 133</text>

  <!-- staff -->
  ${staffLines}
  <text x="152" y="552" font-family="'Noto Music', serif" font-size="112" fill="${C.gold}">𝄞</text>
  <line x1="876" y1="${STAFF_TOP}" x2="876" y2="${BOTTOM_LINE}" stroke="${C.gold}" stroke-opacity="0.8" stroke-width="2"/>
  <rect x="880" y="${STAFF_TOP}" width="5" height="${BOTTOM_LINE - STAFF_TOP}" fill="${C.gold}" opacity="0.8"/>
    ${noteArt}
    ${beams}

  <!-- note names -->
  <text x="140" y="628" font-family="'Noto Sans', sans-serif" font-size="15" letter-spacing="3" fill="${C.muted}">NOTES</text>
  <text x="884" y="628" text-anchor="end" font-family="'Noto Sans', sans-serif" font-size="14" fill="${C.muted}">bar = note length</text>
    ${noteNames}
    ${durationBars}

  <line x1="140" y1="712" x2="884" y2="712" stroke="${C.gold}" stroke-opacity="0.25" stroke-width="1"/>

  <!-- melody number -->
  <text x="512" y="758" text-anchor="middle" font-family="'Noto Serif', serif" font-size="48" font-weight="600" fill="${C.gold2}">Melody No. ${MELODY_NO}</text>
  <text x="514" y="784" text-anchor="middle" font-family="'Noto Sans', sans-serif" font-size="15" letter-spacing="4" fill="${C.muted}">PRELUDE PASS</text>

  <!-- play button, as on the card -->
  <rect x="407" y="800" width="210" height="40" rx="10" fill="url(#btnGrad)"/>
  <text x="512" y="826" text-anchor="middle" font-family="'Noto Sans', sans-serif" font-size="17" font-weight="600" fill="#141414">▶ Play my melody</text>

  <!-- footer -->
  <text x="512" y="916" text-anchor="middle" font-family="'Noto Serif', serif" font-style="italic" font-size="24" fill="${C.gold2}">Open Score — every note on-chain</text>
  <text x="512" y="946" text-anchor="middle" font-family="'Noto Sans', sans-serif" font-size="16" fill="${C.muted}">symphony-opus.pages.dev · C major pentatonic · 1 beat = 0.45 s</text>
</svg>`;

const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
html,body{margin:0;padding:0;width:1024px;height:1024px;overflow:hidden;background:${C.bg}}
svg{display:block;width:1024px;height:1024px}
</style></head><body>${SVG}</body></html>`;

const htmlPath = join(dir, ".render.html");
const outPath = join(dir, "entry.png");
writeFileSync(htmlPath, html);

execFileSync(
  CHROME,
  [
    "--headless",
    "--no-sandbox",
    "--disable-gpu",
    "--hide-scrollbars",
    "--force-device-scale-factor=1",
    `--window-size=1024,1024`,
    `--screenshot=${outPath}`,
    `file://${htmlPath}`,
  ],
  { stdio: "inherit", timeout: 120000 }
);

if (!existsSync(outPath)) throw new Error("entry.png was not produced");
const buf = readFileSync(outPath);
if (buf.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a")
  throw new Error("entry.png is not a valid PNG");
const width = buf.readUInt32BE(16);
const height = buf.readUInt32BE(20);
const size = statSync(outPath).size;
console.log(`entry.png: ${width}x${height}, ${size} bytes`);
if (width !== 1024 || height !== 1024) throw new Error("wrong dimensions");
if (size > 1048576) throw new Error("entry.png exceeds 1 MiB");
console.log("OK");
