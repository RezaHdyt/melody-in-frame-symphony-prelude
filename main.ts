// main.ts — validates the checked-in entry.png and copies it byte-identical
// to the grader output directory. Pure Node built-ins; the image is rendered
// ahead of time by render.mjs, never at runtime (the grader mounts the repo
// read-only).
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const dir = dirname(fileURLToPath(import.meta.url));
const src = join(dir, "entry.png");
const outDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";
const out = join(outDir, "entry.png");

const buf = readFileSync(src);
if (buf.length > 1048576) throw new Error("entry.png exceeds 1 MiB");
if (buf.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a")
  throw new Error("entry.png is not a PNG");
const width = buf.readUInt32BE(16);
const height = buf.readUInt32BE(20);
if (width > 1024 || height > 1024)
  throw new Error("entry.png exceeds 1024x1024");

mkdirSync(outDir, { recursive: true });
writeFileSync(out, buf);
console.log(`entry.png ${width}x${height} ${buf.length} bytes -> ${out}`);
