# Ariadne

A research renderer: a programmable laboratory for light transport, built on TypeScript, WebGPU, and WGSL. For research and for art.

All project documentation lives under [docs/](docs/): the founding worldview ([docs/overview/](docs/overview/)), design decisions ([docs/design/](docs/design/)), the experiment lab notebook ([docs/experiments/](docs/experiments/)), and annotated sources ([docs/references/](docs/references/)). The worldview documents describe commitments and reasoning, not a specification; the concrete design is worked out — and measured — as we build.

## Requirements

- [Node.js](https://nodejs.org/) 20 (≥ 20.19), 22 (≥ 22.13), or ≥ 24 — the `engines` field in package.json, which is the intersection of the dev tools' own requirements (ESLint 10's is the binding one)
- A browser with WebGPU (recent Chrome, Edge, Safari, or Firefox)

## Development

```sh
npm install
npm run dev        # dev server with hot reload
npm test           # run tests once
npm run test:watch # run tests on change
npm run render:ref # CPU reference → out/*.ppm (args: -- <size> <spp>)
npm run typecheck  # tsc, no emit
npm run lint       # eslint
npm run format     # prettier, writes in place
npm run build      # typecheck + production bundle in dist/
```

The dev server serves three pages:

- `/` — a toolchain smoke test (`src/main.ts`): initializes WebGPU and draws
  one gradient triangle. Throwaway; it is not the renderer.
- `/probes.html` — the platform probes of design/02 (WebGPU).
- `/reference.html` — the CPU/GPU twins page (`src/reference-app/`): the CPU
  reference tracer (f64) rendering progressively beside a GPU engine (f32) —
  R1 wavefront by default, or the R0 megakernel, the R2 split wavefront, or
  the light wavefront (the CPU side then runs the reference light tracer,
  design/09) — same scene, same seed, live agreement metrics. Clicking a
  pixel, or "Worst pixel", dissects it with the camera-path microscope
  (design/07). Query strings run the instruments headlessly, printing JSON
  between console sentinels: `?compare=` (image agreement), `?microscope=`
  (camera paths), and `?lightscope=` / `?lightfind=` / `?lightdissect=` (the
  light-path microscope, design/07's amendment — headless only). The CPU
  side is plain TypeScript and still renders without WebGPU (the GPU pane
  then reports it unavailable); the GPU engines, both microscopes, and the
  headless modes require it.

Shaders live in `.wgsl` files and are imported into TypeScript as strings via Vite's `?raw` suffix.
