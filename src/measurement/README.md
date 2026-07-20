# measurement/

**Bucket:** Is — Camera · **Status:** active (Stage 3)

The scene's separate sibling: a sensor (pose + response W) with its film
binding — the W side of I_j = ⟨W_j, L⟩. This is the *probe* side of the pairing,
so it carries **no occluding body**: a body would leak the sensor into T and
break the reuse property (a physical camera housing, if ever modeled, is a
separate scene object, not the measurement). Neither the scene nor the
measurement imports the other; the driver pairs them.

Refs: doc 03 §1, doc 06 §2.
