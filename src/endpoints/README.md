# endpoints/

**Bucket:** Is — splits by role (emitters → Light field, sensors → Camera) · **Status:** active (Stage 2)

The symmetric sampling pair. An emitter or sensor is a **radiometric role**
(emit / respond) layered on a **geometric carrier** (surface / curve / point /
none). They share the sample-a-ray machinery — which is why they are one folder
even though, by *role*, emitters serve the light field and sensors serve the
camera (a straddler by design, doc 06 §5).

Occupants: `emitters/` (area now; point, line, environment later) and
`sensors/` (pinhole now; thin-lens later). Which strategies reach a light
follows from which capabilities its carrier advertises (the capability ladder,
doc 05). Sensors carry a pose but never an occluding body (doc 03 §1).

Refs: doc 02 §7, doc 05, doc 06 §2.
