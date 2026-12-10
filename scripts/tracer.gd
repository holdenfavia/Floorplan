class_name Tracer
extends Node2D
## A short-lived bullet line, muzzle flash and impact mark.

const LINE_TIME := 0.08
const IMPACT_TIME := 0.4

var from := Vector2.ZERO
var to := Vector2.ZERO
var hit_player := false

var _age := 0.0


static func spawn(tree: SceneTree, from_pos: Vector2, to_pos: Vector2, hit_a_player: bool) -> void:
	var parent := tree.get_first_node_in_group("effects")
	if parent == null:
		return
	var t := Tracer.new()
	t.from = from_pos
	t.to = to_pos
	t.hit_player = hit_a_player
	parent.add_child(t)


func _process(delta: float) -> void:
	_age += delta
	if _age > IMPACT_TIME:
		queue_free()
		return
	queue_redraw()


func _draw() -> void:
	var line_alpha := 1.0 - _age / LINE_TIME
	if line_alpha > 0.0:
		draw_line(from, to, Color(1.0, 0.92, 0.6, line_alpha), 2.0)
		draw_circle(from, 6.0, Color(1.0, 0.8, 0.4, line_alpha))
	var impact_alpha := 1.0 - _age / IMPACT_TIME
	if hit_player:
		draw_circle(to, 5.0, Color(1.0, 0.25, 0.2, impact_alpha))
	else:
		draw_circle(to, 3.0, Color(0.9, 0.85, 0.7, impact_alpha))
