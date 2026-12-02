# endpoints/sensors/

Sensor occupants (the `respond` role on a carrier): **pinhole** (built, Stage
2); **thin-lens / physical** later. A sensor has a pose but **no occluding
body** — the aperture is the response's support, not a surface light blocks on
(doc 03 §1).

The face is film-addressed, not spot-addressed (`sampleRay(film)` /
`connect(p)`): underneath sits the same two-step source as an emitter (a
position atom at the pinhole, a smooth direction measure over the view), but
the film parameterization is what the estimator touches. `connect` is the
exact inverse of `sampleRay`'s film→direction map — the round-trip witness
holds the pair together. The pinhole's importance W_e = fl²/(A_film·cos³θ)
(design/09, derived; transport factors stay with the estimator). The pixel
grid and film binding are the measurement's (Stage 3, doc 03 §1); its
statistical referee (constant field → constant film) joins then.
