# Path data — recording, storing, and reusing light paths

Sources consulted for design/07's second-occupant amendment (the
path-record vocabulary). Convention as everywhere in references/: a source
earns its line by being used, and the use site cites back here.

- **OpenPGL (Intel Open Path Guiding Library)** — the `PathSegment` /
  `PathSegmentStorage` design: raw per-segment data (position, direction,
  pdf, BSDF evaluation) recorded during the random walk, with the training
  samples (`SampleData`) _derived afterward_ by post-processing. The
  record-first / views-second architecture design/07's amendment adopts,
  shipped in production renderers.
  https://github.com/OpenPathGuidingLibrary/openpgl

- **ReSTIR path reuse (GRIS; ReSTIR PT)** — the storage duality behind the
  amendment's Layer 1/Layer 2 split: a stored path is either "random
  replay" (store the RNG seed; the path is a pure function of it) or
  "reconnection" (store explicit vertex data), with production hybrids of
  both. Ariadne's replay invariant makes the random-replay form
  universally valid — a `PathIdentity` is a complete lossless path
  representation, so extensional records are caches, never sources of
  truth.
  https://research.nvidia.com/publication/2022-07_generalized-resampled-importance-sampling-foundations-restir
  https://github.com/NVIDIA-RTX/RTXDI/blob/main/Doc/RestirPT.md
