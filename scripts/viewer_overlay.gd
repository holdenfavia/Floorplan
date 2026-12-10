class_name ViewerOverlay
extends Node2D
## One player's private view: darkens everything they can't see and draws their aim.
## It is put on its own render layer, so only that player's half of the screen shows it.

const FOG_COLOR := Color(0.02, 0.02, 0.035, 0.8)
const FAR := 6000.0  ## Fog reaches this far out, enough to cover the whole screen.

var player: Player

var _origin := Vector2.ZERO
var _angles := PackedFloat32Array()
var _points := PackedVector2Array()


func _ready() -> void:
	process_physics_priority = 10  # Run after the players have moved this tick.


func _physics_process(_delta: float) -> void:
	if player == null or not player.alive:
		_points.clear()
	else:
		_origin = player.global_position
		var result := Vision.cast(player.get_world_2d().direct_space_state, _origin,
			player.aim_angle, player.current_fov(), player.current_vision_range(), player.peripheral_radius)
		_angles = result[0]
		_points = result[1]
	queue_redraw()


func _draw() -> void:
	if player == null:
		return
	_draw_fog()
	if player.alive:
		_draw_aim()


## The fog is a ring of quads: from each ray's end point out to FAR, between neighbouring rays.
func _draw_fog() -> void:
	var n := _points.size()
	if n < 3:
		return
	var verts := PackedVector2Array()
	verts.resize(n * 2)
	for i in n:
		verts[i * 2] = _points[i]
		verts[i * 2 + 1] = _origin + Vector2.from_angle(_angles[i]) * FAR
	var colors := PackedColorArray()
	colors.resize(n * 2)
	colors.fill(FOG_COLOR)
	var indices := PackedInt32Array()
	for i in n:
		var j := (i + 1) % n
		var a := i * 2
		var b := i * 2 + 1
		var c := j * 2 + 1
		var d := j * 2
		indices.append(a)
		indices.append(b)
		indices.append(c)
		indices.append(a)
		indices.append(c)
		indices.append(d)
	RenderingServer.canvas_item_add_triangle_array(get_canvas_item(), indices, verts, colors)


## Two faint lines show the cone of fire; the circle at the crosshair is where bullets can land.
func _draw_aim() -> void:
	var p := player.global_position
	var spread := player.current_spread()
	var base := player.aim_angle + player.recoil_offset
	var line_color := Color(1, 1, 1, 0.2)
	for side in [-0.5, 0.5]:
		var dir := Vector2.from_angle(base + spread * side)
		draw_line(p + dir * 24.0, p + dir * 180.0, line_color, 1.0)
	var dist := maxf(p.distance_to(player.aim_point), 40.0)
	var center := p + Vector2.from_angle(base) * dist
	var radius := maxf(3.0, dist * tan(spread * 0.5))
	draw_arc(center, radius, 0.0, TAU, 32, Color(1, 1, 1, 0.75), 1.5)
	draw_circle(center, 1.5, Color(1, 1, 1, 0.9))
