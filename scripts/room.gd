@tool
extends Node2D
## The play area. This script only draws the floor; walls, doors, cover and spawn points
## are child nodes you can move, copy (Ctrl+D) and resize in the editor.

@export var size := Vector2(1600, 1000):
	set(value):
		size = value
		queue_redraw()
@export var indoor_area := Rect2(500, 220, 600, 560):  ## Drawn with a different floor colour.
	set(value):
		indoor_area = value
		queue_redraw()
@export var floor_color := Color(0.2, 0.21, 0.22)
@export var indoor_color := Color(0.25, 0.23, 0.2)
@export var grid_color := Color(1, 1, 1, 0.04)
@export var grid_step := 50.0


func get_spawn(spawn_name: String) -> Marker2D:
	return get_node("Spawns/" + spawn_name) as Marker2D


func _draw() -> void:
	draw_rect(Rect2(Vector2.ZERO, size), floor_color)
	draw_rect(indoor_area, indoor_color)
	var x := grid_step
	while x < size.x:
		draw_line(Vector2(x, 0), Vector2(x, size.y), grid_color)
		x += grid_step
	var y := grid_step
	while y < size.y:
		draw_line(Vector2(0, y), Vector2(size.x, y), grid_color)
		y += grid_step
