class_name Vision
## Line-of-sight helper: casts a fan of rays to find the area a player can see.

const CONE_STEP_DEG := 0.75   ## Ray spacing inside the vision cone (smaller = smoother, slower).
const BACK_STEP_DEG := 6.0    ## Ray spacing for the small "peripheral" circle behind you.
const EDGE := 0.0005


## Sweeps a full circle starting at the left edge of the cone. Inside the cone rays reach `reach`;
## everywhere else they reach `peripheral`. Walls stop them.
## Returns [angles: PackedFloat32Array, points: PackedVector2Array] (one entry per ray).
static func cast(space: PhysicsDirectSpaceState2D, origin: Vector2, facing: float,
		fov: float, reach: float, peripheral: float) -> Array:
	var half := fov * 0.5
	var angles := PackedFloat32Array()
	var reaches := PackedFloat32Array()

	var cone_steps := maxi(ceili(fov / deg_to_rad(CONE_STEP_DEG)), 1)
	for i in cone_steps + 1:
		angles.append(facing - half + fov * i / cone_steps)
		reaches.append(reach)

	var back := TAU - fov - EDGE * 2.0
	var back_steps := maxi(ceili(back / deg_to_rad(BACK_STEP_DEG)), 1)
	for i in back_steps + 1:
		angles.append(facing + half + EDGE + back * i / back_steps)
		reaches.append(peripheral)

	var points := PackedVector2Array()
	points.resize(angles.size())
	var query := PhysicsRayQueryParameters2D.new()
	query.collision_mask = Layers.WALLS
	query.from = origin
	for i in angles.size():
		query.to = origin + Vector2.from_angle(angles[i]) * reaches[i]
		var hit := space.intersect_ray(query)
		points[i] = hit.position if not hit.is_empty() else query.to
	return [angles, points]
