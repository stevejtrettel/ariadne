# oracle/ — the frozen proof-of-concept

The milestone-1 renderer, moved here wholesale (mechanical commit, path
fixes only) per `docs/architecture/04-rewrite-plan.md` §5. Its role
under the rewrite:

- **Oracle.** Its images and behaviors are the acceptance tests of the
  new system. Every rewrite stage gates on same-seed agreement with
  this code (per-path where the sampling contract makes it possible,
  which is everywhere — doc 04 §6).
- **Quarry.** Individual verified computations may be copied *with
  citation* into homes chosen from scratch. No file placement, module
  boundary, or folder name crosses over.
- **The renderer.** Until its successor passes the oracle gates, this
  is the project's fully functional renderer — no half-migrated hybrid
  ever exists.

**Frozen:** no edits land here except path fixes forced by repository
mechanics. Its 92 tests run in the main suite (`oracle/tests/`) and
must stay green at every rewrite stage. The lab pages (`index.html`,
`probes.html`, `reference.html` at the repo root) currently point here
and migrate to the new system as its stages land.

Deleted in one commit at rewrite stage 7, when the final acceptance
gate passes.
