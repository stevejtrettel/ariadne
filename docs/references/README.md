# references/

Links and sources that proved useful, kept so that "where did that come from?" always
has an answer. One markdown file per topic area, each entry annotated with what the
source actually contributed and which design document or code cites it. A link earns
its place here by _being used_ — this is not a reading list.

Two standing rules (also pinned in `docs/design/00-plan-shape.md`):

1. **Every design decision doc's prior-art section records its sources here** (as well
   as citing them inline).
2. **Any implementation copied or adapted from an external source is cited at the
   site** — a comment with the source URL, author, and license where relevant — and the
   source gets an entry in the matching topic file.

Contents:

- `sampling.md` — sources behind the randomness system (design/01).
- `webgpu-platform.md` — sources behind the probe methodology (design/02).
- `wavefront.md` — sources on wavefront kernel/queue architecture (design/02, design/03).
- `spectral.md` — sources behind hero-wavelength spectral transport (design/04).
- `materials.md` — sources behind the BSDF census (the dielectric; design/05's
  material notes, experiment 006).
- `light-transport.md` — the measurement equation, importance, and
  bidirectional strategy taxonomy (design/09: the light tracer; later BDPT).
- `path-data.md` — recording/storing/reusing path data: OpenPGL's
  record-then-derive architecture and ReSTIR's replay-vs-reconnection
  storage duality (design/07's path-record vocabulary amendment).
