class_name PlayerInputState
extends RefCounted
## Everything a player "wants to do" this physics tick.
## The Player only ever reads this, never the keyboard directly. For online play, the client
## sends this (as a Dictionary via to_dict) to the server, which runs the simulation.

var move := Vector2.ZERO        ## -1..1 on each axis.
var aim_dir := Vector2.RIGHT    ## Where the player wants to point (normalized).
var aim_distance := 250.0       ## How far away the cursor is (for the crosshair).
var fire_held := false
var fire_pressed := false       ## True only on the tick the trigger was pulled.
var steady := false             ## Hold to aim carefully: slower, more accurate, narrower view.
var reload_pressed := false
var swap_pressed := false
var interact_pressed := false


func to_dict() -> Dictionary:
	return {
		"move": move, "aim_dir": aim_dir, "aim_distance": aim_distance,
		"fire_held": fire_held, "fire_pressed": fire_pressed, "steady": steady,
		"reload_pressed": reload_pressed, "swap_pressed": swap_pressed,
		"interact_pressed": interact_pressed,
	}


static func from_dict(d: Dictionary) -> PlayerInputState:
	var s := PlayerInputState.new()
	for key in d:
		s.set(key, d[key])
	return s
