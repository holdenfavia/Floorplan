@tool
class_name Door
extends StaticBody2D
## A door players can open and close (E / gamepad A / O). While open it doesn't block
## movement, bullets or vision. Resize it in the Inspector to fit a gap in a wall.

@export var size := Vector2(16, 80):
	set(value):
		size = value
		_update_shape()
		queue_redraw()
@export var starts_open := false:
	set(value):
		starts_open = value
		if Engine.is_editor_hint():
			is_open = value
		queue_redraw()

var is_open := false
var _shape_node: CollisionShape2D


func _ready() -> void:
	collision_layer = Layers.WALLS
	collision_mask = 0
	add_to_group("doors")
	_update_shape()
	set_open(starts_open)


func toggle() -> void:
	if is_open and _blocked_by_player():
		return  # Don't close the door on someone standing in it.
	set_open(not is_open)


func reset() -> void:
	set_open(starts_open)


func set_open(open: bool) -> void:
	is_open = open
	if _shape_node != null:
		_shape_node.set_deferred("disabled", open)
	queue_redraw()


func _update_shape() -> void:
	if _shape_node == null:
		_shape_node = CollisionShape2D.new()
		_shape_node.shape = RectangleShape2D.new()
		add_child(_shape_node, false, INTERNAL_MODE_FRONT)
	(_shape_node.shape as RectangleShape2D).size = size


func _blocked_by_player() -> bool:
	var rect := Rect2(global_position - size / 2.0, size).grow(Player.RADIUS)
	for node in get_tree().get_nodes_in_group("players"):
		var p := node as Player
		if p != null and p.alive and rect.has_point(p.global_position):
			return true
	return false


func _draw() -> void:
	var rect := Rect2(-size / 2.0, size)
	if is_open:
		draw_rect(rect, Color(0.6, 0.45, 0.28, 0.35), false, 1.0)
	else:
		draw_rect(rect, Color(0.55, 0.38, 0.22))
		draw_rect(rect, Color(0.3, 0.2, 0.1), false, 2.0)
