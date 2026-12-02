# Particle Drawing

A web-based 3D vector drawing and animation tool for artists who draw with a pen tablet.

Every line you draw is kept as an editable curve in 3D space, with the pressure, speed and tilt of your hand. That curve can be rendered as dense GPU particles or as a textured ribbon, animated on, tweened, smeared, and pushed around by forces. The timeline works like a traditional 2D animation tool (layers, drawings, holds, onion skin) and adds keyframes, cameras and effects.

**Try it in your browser: https://dlobser.github.io/particle-drawing/** (Chrome or Edge; nothing to install).

**Status: early and rough.** It was built quickly and large parts have only been tested with simulated input. Read [Known limitations](docs/help/known-limitations.md) before relying on anything.

## What it does

- **Drawing**: pressure, speed and tilt dynamics with response curves; per-line curves you can edit afterwards; stabiliser; eraser modes; symmetry; a persistent brush library.
- **Looks**: particle lines with cross-section profiles and grain, ribbon lines with textures, stackable and swappable after drawing.
- **Animation**: frames, holds and onion skin; keys with dope sheet and curve view; draw-on; tweening between drawings with per-key timing; echoes and dashes; audio and expressions as drivers.
- **Effects**: forces (noise, swirl, wave, gravity and more), painted vector fields, 2D fluid, smear and wet brush, depth of field and fog.
- **3D**: draw on planes, spheres, cylinders and imported models at any depth; render and work cameras; camera rigs.
- **Output**: PNG and JPG sequences with alpha, video, accumulation passes for very dense particle renders.

## Requirements

- A browser with WebGPU: current Chrome or Edge.
- Node.js 20 or newer to run it locally.
- A pen tablet is strongly recommended. On Windows with a Wacom tablet, turn on **Use Windows Ink** in the Wacom settings or the browser receives no pressure.
- A discrete graphics card helps a lot. On Windows, set your browser to **High performance** in Settings > System > Display > Graphics.

## Run it

```
npm install
npm run dev
```

Open the address it prints. Drawings autosave in the browser for that address; use File > Save to keep a `.pdraw` file.

Other commands: `npm test`, `npm run build`, `npm run helper` (local helper for writing image sequences and encoding video with ffmpeg), `npm run help:build` (rebuild the help).

## Help

- In the app: press **F1**.
- On GitHub: start at [docs/help/index.md](docs/help/index.md). Tutorials are in [docs/help/tutorials](docs/help/tutorials/index.md).
- Problems: [Troubleshooting](docs/help/troubleshooting.md).

### Ask an AI assistant

The whole help is available as one file for use with an AI assistant:

1. Download [docs/help/dist/particle-drawing-help.md](docs/help/dist/particle-drawing-help.md) (about 310 KB, roughly 80,000 tokens).
2. Give it to the assistant together with the helper prompt in [docs/help/ask-an-ai.md](docs/help/ask-an-ai.md).
3. Ask your question.

## For developers

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): code map and extension points.
- [docs/STATUS.md](docs/STATUS.md): what is built, what is not, what has never been verified.
- [docs/DECISIONS.md](docs/DECISIONS.md): design decisions and their reasons.
- [plan/index.html](plan/index.html): the original design plan. It describes intent, not what is built.

## Licence

No licence has been chosen yet. Until one is added, the code is published for reading and trying out, and all rights are reserved.
