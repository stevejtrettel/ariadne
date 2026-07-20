# accel/bvh/

Bounding-volume hierarchy: SAH build, node layout, ray traversal. The first and
primary accelerator (geometry's transparent aggregate). Reference traversal is
recursion; engine traversal is a bounded stack parked in a struct (doc 02 §9).
