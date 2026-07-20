# estimator/

**Bucket:** Compute · **Status:** active (Stage 3)

The tight cluster that turns paths into an estimate — one folder because these
mutually reference and are read together (doc 06 §4): the **walk**
(`sampleSubpath`), **MIS**, **contribution** (f_j evaluated cold on a
`PathRecord`), and the thin named estimators **pt / lt**. Each estimator is a
pure *sample → contribution-set* function; the film applies the contributions
(so an MLT driver can intercept the strategy→film edge without touching the
estimator).

Occupants: `techniques/` (interchangeable sampling recipes) and `drivers/`
(interchangeable render orchestrations). The uniform technique interface and the
interpreter/bench are deferred to BDPT, their shapes bound by doc 02 §15.

Refs: doc 02 §9.
