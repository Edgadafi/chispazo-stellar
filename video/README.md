# CHI$PAZ0 demo video

HTML/CSS/SVG animation of real production captures. No stock footage, no generated images, no music.

## Capture

```bash
cd video
npm install
node capture.mjs
```

Captures `https://chispazo-stellar.vercel.app` in English and the light theme. Payment-link tokens (`?t=...`) are blurred. If a live step fails, the script stops and writes `captures/FAILURE.txt`.

Scene 4 uses the provided merchant report capture. Restock stays a placeholder until a successful production restock screenshot is provided. The restock view that failed with `spawn stellar ENOENT` is not used.

## Render

```bash
node render.mjs
```

This writes one still per scene in `stills/` and a 720p review file at `video/chispazo-demo.mp4`.

1080p is opt-in:

```bash
node render.mjs --final
```

Optional voice mix: put `video/voice.m4a` in this folder and run `node render.mjs --voice`.

Captions: `chispazo-demo.srt`.
