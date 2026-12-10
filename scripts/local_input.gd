class_name LocalInput
extends Node
## Reads the keyboard / mouse / gamepad for one local player and turns it into a PlayerInputState.
## Later, a network version of this node can supply input received from another computer instead.

enum Scheme { KEYBOARD_MOUSE, GAMEPAD_OR_KEYS }

const KEY_TURN_SPEED := 2.6  ## Radians per second when turning with the arrow keys.
const PAD_AIM_DISTANCE := 260.0

@export var scheme := Scheme.KEYBOARD_MOUSE
@export var prefix := "p1_"  ## Which set of actions to read ("p1_" or "p2_").

## Needed for mouse aim: the half of the screen this player sees.
var mouse_container: Control
var mouse_viewport: SubViewport

var _aim_dir := Vector2.RIGHT


func reset_aim(direction: Vector2) -> void:
	_aim_dir = direction.normalized()


func gather(player: Player) -> PlayerInputState:
	var s := PlayerInputState.new()
	var p := prefix
	s.move = Input.get_vector(p + "left", p + "right", p + "up", p + "down")
	s.fire_held = Input.is_action_pressed(p + "fire")
	s.fire_pressed = Input.is_action_just_pressed(p + "fire")
	s.steady = Input.is_action_pressed(p + "steady")
	s.reload_pressed = Input.is_action_just_pressed(p + "reload")
	s.swap_pressed = Input.is_action_just_pressed(p + "swap")
	s.interact_pressed = Input.is_action_just_pressed(p + "interact")

	if scheme == Scheme.KEYBOARD_MOUSE:
		var to_mouse := _mouse_world() - player.global_position
		if to_mouse.length() > 4.0:
			_aim_dir = to_mouse.normalized()
		s.aim_distance = to_mouse.length()
	else:
		var stick := Input.get_vector(p + "aim_left", p + "aim_right", p + "aim_up", p + "aim_down")
		if stick.length() > 0.3:
			_aim_dir = stick.normalized()
		var turn := Input.get_axis(p + "turn_left", p + "turn_right")
		if turn != 0.0:
			var speed := KEY_TURN_SPEED * (0.5 if s.steady else 1.0)
			_aim_dir = _aim_dir.rotated(turn * speed * get_physics_process_delta_time())
		s.aim_distance = PAD_AIM_DISTANCE

	s.aim_dir = _aim_dir
	return s


func _mouse_world() -> Vector2:
	if mouse_container == null or mouse_viewport == null:
		return Vector2.ZERO
	var local := mouse_container.get_local_mouse_position()
	return mouse_viewport.get_canvas_transform().affine_inverse() * local
