# Ariadne

A research renderer: a programmable laboratory for light transport, built on TypeScript, WebGPU, and WGSL. For research and for art.

The founding worldview — what the project is, the machine it runs on, its transport model, and the open decision space — lives in [overview_docs/](overview_docs/). Those documents describe commitments and reasoning, not a specification; the concrete design is worked out as we build.

## Requirements

- [Node.js](https://nodejs.org/) ≥ 20
- A browser with WebGPU (recent Chrome, Edge, Safari, or Firefox)

## Development

```sh
npm install
npm run dev        # dev server with hot reload
npm test           # run tests once
npm run test:watch # run tests on change
npm run typecheck  # tsc, no emit
npm run lint       # eslint
npm run format     # prettier, writes in place
npm run build      # typecheck + production bundle in dist/
```

Shaders live in `.wgsl` files and are imported into TypeScript as strings via Vite's `?raw` suffix.
