@tool
class_name Wall
extends StaticBody2D
## A solid rectangle. Change "size" in the Inspector and move it around in the 2D view.
## Normal walls block movement, bullets and vision. Turn on "low" for waist-high cover that
## only blocks movement (you can see and shoot over it).

@export var size := Vector2(100, 20):
	set(value):
		size = value
		_update_shape()
		queue_redraw()
@export var color := Color(0.55, 0.57, 0.6):
	set(value):
		color = value
		queue_redraw()
@export var low := false:
	set(value):
		low = value
		collision_layer = Layers.LOW_COVER if low else Layers.WALLS
		queue_redraw()

var _shape_node: CollisionShape2D


func _ready() -> void:
	collision_layer = Layers.LOW_COVER if low else Layers.WALLS
	collision_mask = 0
	_update_shape()


func _update_shape() -> void:
	if _shape_node == null:
		_shape_node = CollisionShape2D.new()
		_shape_node.shape = RectangleShape2D.new()
		add_child(_shape_node, false, INTERNAL_MODE_FRONT)
	(_shape_node.shape as RectangleShape2D).size = size


func _draw() -> void:
	var rect := Rect2(-size / 2.0, size)
	if low:
		draw_rect(rect, color.darkened(0.2))
		draw_rect(rect.grow(-4.0), color.lightened(0.1), false, 2.0)
	else:
		draw_rect(rect, color)
		draw_rect(rect, color.darkened(0.35), false, 2.0)
