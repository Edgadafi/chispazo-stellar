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
const V2 = args.has("--reel-v2");
const HD = V2 || args.has("--reel-hd");
const REEL = HD || args.has("--reel");
const VOICE = !REEL && (args.has("--voice") || fs.existsSync(path.join(ROOT, "voice.m4a")));
const WIDTH = REEL ? 1080 : FINAL ? 1920 : 1280;
const HEIGHT = REEL ? 1920 : FINAL ? 1080 : 720;
const PAGE_QUERY = REEL ? "reel=1" : "";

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

// Stills, one representative frame per scene.
{
  const page = await browser.newPage({ viewport: { width: WIDTH, height: HEIGHT } });
  const frames = [
    [REEL ? "reel-scene-1.png" : "scene-1.png", 6],
    [REEL ? "reel-scene-2.png" : "scene-2.png", 35],
    [REEL ? "reel-scene-3.png" : "scene-3.png", 54],
    [REEL ? "reel-scene-4.png" : "scene-4.png", 84],
    [REEL ? "reel-scene-5.png" : "scene-5.png", 98],
  ];
  for (const [name, t] of frames) {
    const query = [`still=${t}`, PAGE_QUERY].filter(Boolean).join("&");
    await page.goto(`${origin}/scenes/index.html?${query}`, { waitUntil: "networkidle" });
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

if (HD) {
  // v2 rasterizes at 1080x1920 so 780px captures are not upscaled.
  const scale = V2 ? 1 : 2;
  const frameDir = path.join(OUT, V2 ? "reel-v2-frames" : "reel-hd-frames");
  fs.rmSync(frameDir, { recursive: true, force: true });
  fs.mkdirSync(frameDir, { recursive: true });
  const context = await browser.newContext({
    viewport: { width: WIDTH, height: HEIGHT },
    deviceScaleFactor: scale,
  });
  const page = await context.newPage();
  await page.goto(`${origin}/scenes/index.html?reel=1&seek=1`, { waitUntil: "networkidle" });
  await page.waitForFunction(() => window.DEMO_ASSETS_READY === true, null, { timeout: 15000 });
  const frameCount = 105 * 30;
  for (let i = 0; i < frameCount; i++) {
    const t = i / 30;
    await page.evaluate((time) => window.seekDemo(time), t);
    const name = `frame-${String(i).padStart(5, "0")}.png`;
    await page.screenshot({ path: path.join(frameDir, name), type: "png" });
    if (i % 150 === 0) console.error(`hd frame ${i}/${frameCount}`);
  }
  await context.close();
  await browser.close();
  server.close();

  const dest = path.join(ROOT, V2 ? "chispazo-reel-v2.mp4" : "chispazo-reel-hd.mp4");
  await run("ffmpeg", [
    "-y",
    "-framerate", "30",
    "-i", path.join(frameDir, "frame-%05d.png"),
    "-frames:v", String(frameCount),
    "-vf", V2
      ? `scale=${WIDTH}:${HEIGHT}:flags=lanczos`
      : `scale=${WIDTH}:${HEIGHT}:flags=lanczos,unsharp=3:3:0.45:3:3:0.0`,
    "-c:v", "libx264",
    "-profile:v", "high",
    "-level:v", "4.2",
    "-pix_fmt", "yuv420p",
    "-preset", "slow",
    "-b:v", "7M",
    "-minrate", "7M",
    "-maxrate", "7M",
    "-bufsize", "14M",
    "-g", "30",
    "-keyint_min", "30",
    "-x264-params", "nal-hrd=cbr:force-cfr=1",
    "-movflags", "+faststart",
    "-an",
    dest,
  ]);
  const stat = fs.statSync(dest);
  console.log(JSON.stringify({ dest, bytes: stat.size, width: WIDTH, height: HEIGHT, fps: 30, voice: false }, null, 2));
  process.exit(0);
}

const context = await browser.newContext({
  viewport: { width: WIDTH, height: HEIGHT },
  recordVideo: { dir: OUT, size: { width: WIDTH, height: HEIGHT } },
});
const page = await context.newPage();
const holdQuery = ["hold=1", PAGE_QUERY].filter(Boolean).join("&");
await page.goto(`${origin}/scenes/index.html?${holdQuery}`, { waitUntil: "networkidle" });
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
  const w = REEL ? 90 : 160;
  const h = REEL ? 160 : 90;
  const sampleX = REEL ? 45 : 62;
  // Reel logo sits lower than the landscape card. Sample the phone body,
  // which stays dark until scene 2, instead of the bright coin.
  const sampleY = REEL ? 28 : 15;
  const raw = await new Promise((resolve, reject) => {
    const child = spawn("ffmpeg", [
      "-v", "error",
      "-i", file,
      "-t", "16",
      "-vf", `fps=25,scale=${w}:${h}`,
      "-f", "rawvideo",
      "-pix_fmt", "rgb24",
      "-",
    ]);
    const chunks = [];
    child.stdout.on("data", (chunk) => chunks.push(chunk));
    child.on("exit", (code) => (code === 0 ? resolve(Buffer.concat(chunks)) : reject(new Error(`ffmpeg scan ${code}`))));
  });
  const frameSize = w * h * 3;
  const frames = Math.floor(raw.length / frameSize);
  for (let i = Math.floor(10 * 25); i < frames; i++) {
    const o = i * frameSize + (sampleY * w + sampleX) * 3;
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

const silent = path.join(OUT, REEL ? "chispazo-reel.mp4" : FINAL ? "chispazo-demo-1080p.mp4" : "chispazo-demo-720p.mp4");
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

const dest = path.join(ROOT, REEL ? "chispazo-reel.mp4" : FINAL ? "chispazo-demo.mp4" : "chispazo-demo-720p.mp4");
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
