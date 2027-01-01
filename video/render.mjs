/**
 * Render CHI$PAZ0 demo.
 * Default: stills + 720p review MP4.
 * 1080p final is opt-in: node render.mjs --final
 * Optional voice: place video/voice.m4a, then node render.mjs --voice
 */
import { chromium } from "playwright";
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const STILLS = path.join(ROOT, "stills");
const OUT = path.join(ROOT, "out");
const args = new Set(process.argv.slice(2));
const FINAL = args.has("--final");
const VOICE = args.has("--voice") || fs.existsSync(path.join(ROOT, "voice.m4a"));
const WIDTH = FINAL ? 1920 : 1280;
const HEIGHT = FINAL ? 1080 : 720;

fs.mkdirSync(STILLS, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });

function run(cmd, argv) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, argv, { stdio: "inherit" });
    child.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`${cmd} ${code}`))));
  });
}

function serve() {
  const mime = {
    ".html": "text/html",
    ".css": "text/css",
    ".js": "text/javascript",
    ".png": "image/png",
    ".svg": "image/svg+xml",
  };
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    let file = path.join(ROOT, decodeURIComponent(url.pathname));
    if (url.pathname === "/") file = path.join(ROOT, "scenes/index.html");
    if (!file.startsWith(ROOT)) {
      res.writeHead(403);
      res.end();
      return;
    }
    fs.readFile(file, (err, data) => {
      if (err) {
        res.writeHead(404);
        res.end("not found");
        return;
      }
      res.writeHead(200, { "content-type": mime[path.extname(file)] || "application/octet-stream" });
      res.end(data);
    });
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve(server));
  });
}

const needed = [
  "captures/02-menu.png",
  "captures/02-add.png",
  "captures/02-charge-qr.png",
  "captures/03-pay.png",
  "captures/03-receipt.png",
  "captures/03-verify.png",
  "captures/03-expert.png",
  "captures/04-merchant-report.png",
  "captures/04-restock-propose.png",
  "assets/logo-chrome-lockup.png",
];
for (const rel of needed) {
  if (!fs.existsSync(path.join(ROOT, rel))) {
    throw new Error(`Missing ${rel}. Run node capture.mjs first.`);
  }
}

const server = await serve();
const { port } = server.address();
const origin = `http://127.0.0.1:${port}`;

const browser = await chromium.launch({ channel: "chrome", headless: true });

// Stills at 1920x1080, one representative frame per scene.
{
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  const frames = [
    ["scene-1.png", 6],
    ["scene-2.png", 35],
    ["scene-3.png", 54],
    ["scene-4.png", 84],
    ["scene-5.png", 98],
  ];
  for (const [name, t] of frames) {
    await page.goto(`${origin}/scenes/index.html?still=${t}`, { waitUntil: "networkidle" });
    await page.waitForFunction(() => window.DEMO_ASSETS_READY === true, null, { timeout: 15000 });
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(STILLS, name) });
  }
  await page.close();
}

if (args.has("--stills-only")) {
  await browser.close();
  server.close();
  process.exit(0);
}

const context = await browser.newContext({
  viewport: { width: 1920, height: 1080 },
  recordVideo: { dir: OUT, size: { width: 1920, height: 1080 } },
});
const page = await context.newPage();
await page.goto(`${origin}/scenes/index.html?hold=1`, { waitUntil: "networkidle" });
await page.waitForFunction(() => window.DEMO_ASSETS_READY === true, null, { timeout: 15000 });
await page.evaluate(() => window.startDemo());
await page.waitForFunction(() => window.DEMO_DONE === true, null, { timeout: 120000 });
await page.waitForTimeout(250);
const video = page.video();
await context.close();
const webm = await video.path();
await browser.close();
server.close();

async function findLeadIn(file) {
  const raw = await new Promise((resolve, reject) => {
    const child = spawn("ffmpeg", [
      "-v", "error",
      "-i", file,
      "-t", "16",
      "-vf", "fps=25,scale=160:90",
      "-f", "rawvideo",
      "-pix_fmt", "rgb24",
      "-",
    ]);
    const chunks = [];
    child.stdout.on("data", (chunk) => chunks.push(chunk));
    child.on("exit", (code) => (code === 0 ? resolve(Buffer.concat(chunks)) : reject(new Error(`ffmpeg scan ${code}`))));
  });
  const w = 160;
  const h = 90;
  const frameSize = w * h * 3;
  const frames = Math.floor(raw.length / frameSize);
  for (let i = Math.floor(10 * 25); i < frames; i++) {
    const o = i * frameSize + (15 * w + 62) * 3;
    const r = raw[o];
    const g = raw[o + 1];
    const b = raw[o + 2];
    if (r > 80 && g > 80 && b > 80) {
      // Keep 0:12 on the opening card. Scene 2 starts on the following frame.
      return Math.max(0, i / 25 - (12 + 1 / 30));
    }
  }
  throw new Error("Could not find the scene 2 cut to align the opening.");
}

const leadIn = await findLeadIn(webm);

const silent = path.join(OUT, FINAL ? "chispazo-demo-1080p.mp4" : "chispazo-demo-720p.mp4");
await run("ffmpeg", [
  "-y",
  "-i", webm,
  "-ss", leadIn.toFixed(3),
  "-t", "105",
  "-vf", `scale=${WIDTH}:${HEIGHT}:flags=lanczos,fps=30`,
  "-c:v", "libx264",
  "-pix_fmt", "yuv420p",
  "-crf", "20",
  "-bf", "0",
  "-movflags", "+faststart",
  "-an",
  silent,
]);

const dest = path.join(ROOT, FINAL ? "chispazo-demo.mp4" : "chispazo-demo-720p.mp4");
if (VOICE && fs.existsSync(path.join(ROOT, "voice.m4a"))) {
  await run("ffmpeg", [
    "-y",
    "-i", silent,
    "-i", path.join(ROOT, "voice.m4a"),
    "-c:v", "copy",
    "-c:a", "aac",
    "-shortest",
    dest,
  ]);
} else {
  fs.copyFileSync(silent, dest);
}

const stat = fs.statSync(dest);
if (stat.size > 100 * 1024 * 1024) {
  throw new Error(`MP4 is ${stat.size} bytes, over 100 MB`);
}
console.log(JSON.stringify({ dest, bytes: stat.size, width: WIDTH, height: HEIGHT, voice: VOICE && fs.existsSync(path.join(ROOT, "voice.m4a")) }, null, 2));
