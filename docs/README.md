# docs/

Ariadne's paper trail, in five parts — each with its own README:

- [overview/](overview/) — **the worldview.** What the project is, the machine it
  runs on, its transport model, the decision space, and prior art. Commitments and
  reasoning, written before building; not a specification.
- [architecture/](architecture/) — **the synthesis.** The top-down system
  vocabulary (measurement, technique, estimator) and eventually the architecture
  document itself — written after real occupants existed to test it against, per
  the second-occupant rule.
- [design/](design/) — **the decisions.** The plan shape and one numbered document
  per design question: argued, prior-art-checked, and marked with a status. Code
  conforms to these documents.
- [experiments/](experiments/) — **the evidence.** The lab notebook: one numbered
  entry per experiment, prediction written before the run, results device-stamped,
  findings labeled with their evidence tier. Decisions cite these; these cite
  nothing but data.
- [references/](references/) — **the sources.** Annotated links that earned their
  place by being used, one topic file each; every copied or adapted implementation
  cites its source both at the site and here.

The flow between them: overview sets the invariants → design argues choices,
consulting references and commissioning experiments → experiments return evidence →
design records the decision the evidence supports → architecture synthesizes what
the built system demonstrates and feeds the next round of design. When a document
and reality disagree, the document gets revised on purpose — never silently.
