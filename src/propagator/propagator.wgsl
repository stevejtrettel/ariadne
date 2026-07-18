// WGSL twin of src/propagator (design/06 conventions). The Euclidean
// occupant's operations as named functions — kernels speak the propagator
// vocabulary from the first dispatch, so milestone 2's swap stays localized
// on both sides. Tolerance twin (CPU computes in f64).
//
// The set-valued connect: WGSL has no arrays-of-unknown-size returns; the
// Euclidean occupant returns one connection with a validity flag (a zero-
// length span connects nowhere). Multiplicity beyond one arrives with the
// occupant that needs it, changing call sites — which is exactly the forcing
// function milestone 2 is for.

// ---- euclidean.ts twin ------------------------------------------------------

const ORIGIN_EPSILON: f32 = 1e-3;

struct Connection {
  valid: u32,
  direction: vec3f,
  arrival_direction: vec3f,
  distance: f32,
}

fn propagator_connect(a: vec3f, b: vec3f) -> Connection {
  let span = b - a;
  let distance = length(span);
  if (distance == 0.0) {
    return Connection(0u, vec3f(0.0), vec3f(0.0), 0.0);
  }
  let direction = span * (1.0 / distance);
  return Connection(1u, direction, direction, distance);
}

// The measure-conversion Jacobian |dω/dA⊥| of a connection: converts an area
// density at the target into a solid-angle density at the source. Euclidean:
// distance²/cosθ. Free function over (distance, cosθ) because WGSL structs
// carry no methods; the connection supplies the distance.
fn propagator_area_to_solid_angle(distance: f32, cos_theta: f32) -> f32 {
  return (distance * distance) / cos_theta;
}

fn propagator_offset_origin(position: vec3f, normal: vec3f) -> vec3f {
  return position + normal * ORIGIN_EPSILON;
}
