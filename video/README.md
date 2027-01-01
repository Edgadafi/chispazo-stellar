# CHI$PAZ0 demo video

HTML/CSS/SVG animation of real production captures. No stock footage, no generated images, no music.

## Capture

```bash
cd video
npm install
node capture.mjs
```

Captures `https://chispazo-stellar.vercel.app` in English and the light theme. Payment-link tokens (`?t=...`) are blurred. If a live step fails, the script stops and writes `captures/FAILURE.txt`.

Scene 4 uses the provided merchant report and the English restock proposal capture. The restock view that failed with `spawn stellar ENOENT` is not used. The proposal is shown as proposed, not as a completed supplier payment.

## Render

```bash
node render.mjs
```

This writes one still per scene in `stills/` and a 720p review file at `video/chispazo-demo-720p.mp4`.

1080p final:

```bash
node render.mjs --final
```

That writes `video/chispazo-demo.mp4` at 1920x1080.

Instagram reel, 1080x1920:

```bash
node render.mjs --reel
```

That writes `video/chispazo-reel.mp4`. It uses the same captures and timing as the landscape demo.

Instagram upload master, 1080x1920:

```bash
node render.mjs --reel-hd
```

That writes `video/chispazo-reel-hd.mp4`. It rasterizes each frame from the original scene captures, then encodes H.264 High at a higher bitrate so text stays readable after Instagram recompresses the upload.

Reel v2, smoother motion and native-resolution captures:

```bash
node render.mjs --reel-v2
```

That writes `video/chispazo-reel-v2.mp4`.

Optional voice mix: put `video/voice.m4a` in this folder and run `node render.mjs --voice`.

Captions: `chispazo-demo.srt`.
