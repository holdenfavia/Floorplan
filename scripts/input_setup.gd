extends Node
## Creates every input action the game uses. All controls live here, so to rebind a key
## just change it below. (Runs automatically at startup: see Project Settings > Autoload.)
##
## Player 1: keyboard + mouse.
## Player 2: any gamepad, OR the alternate keys on the right side of the keyboard.

const ALL_DEVICES := -1


func _enter_tree() -> void:
	# --- Player 1: keyboard + mouse ---
	_key("p1_up", KEY_W)
	_key("p1_down", KEY_S)
	_key("p1_left", KEY_A)
	_key("p1_right", KEY_D)
	_mouse("p1_fire", MOUSE_BUTTON_LEFT)
	_mouse("p1_steady", MOUSE_BUTTON_RIGHT)
	_key("p1_reload", KEY_R)
	_key("p1_swap", KEY_Q)
	_key("p1_interact", KEY_E)

	# --- Player 2: gamepad ---
	_joy_axis("p2_up", JOY_AXIS_LEFT_Y, -1.0)
	_joy_axis("p2_down", JOY_AXIS_LEFT_Y, 1.0)
	_joy_axis("p2_left", JOY_AXIS_LEFT_X, -1.0)
	_joy_axis("p2_right", JOY_AXIS_LEFT_X, 1.0)
	_joy_axis("p2_aim_up", JOY_AXIS_RIGHT_Y, -1.0)
	_joy_axis("p2_aim_down", JOY_AXIS_RIGHT_Y, 1.0)
	_joy_axis("p2_aim_left", JOY_AXIS_RIGHT_X, -1.0)
	_joy_axis("p2_aim_right", JOY_AXIS_RIGHT_X, 1.0)
	_joy_axis("p2_fire", JOY_AXIS_TRIGGER_RIGHT, 1.0)
	_joy_axis("p2_steady", JOY_AXIS_TRIGGER_LEFT, 1.0)
	_joy_button("p2_reload", JOY_BUTTON_X)
	_joy_button("p2_swap", JOY_BUTTON_Y)
	_joy_button("p2_interact", JOY_BUTTON_A)

	# --- Player 2: alternate keys (if you have no gamepad) ---
	_key("p2_up", KEY_I)
	_key("p2_down", KEY_K)
	_key("p2_left", KEY_J)
	_key("p2_right", KEY_L)
	_key("p2_turn_left", KEY_LEFT)
	_key("p2_turn_right", KEY_RIGHT)
	_key("p2_fire", KEY_UP)
	_key("p2_reload", KEY_DOWN)
	_key("p2_steady", KEY_U)
	_key("p2_interact", KEY_O)
	_key("p2_swap", KEY_P)


func _ensure(action: String) -> void:
	if not InputMap.has_action(action):
		InputMap.add_action(action, 0.25)


func _key(action: String, keycode: Key) -> void:
	_ensure(action)
	var e := InputEventKey.new()
	e.physical_keycode = keycode  # physical = same key position on any keyboard layout
	InputMap.action_add_event(action, e)


func _mouse(action: String, button: MouseButton) -> void:
	_ensure(action)
	var e := InputEventMouseButton.new()
	e.button_index = button
	InputMap.action_add_event(action, e)


func _joy_button(action: String, button: JoyButton) -> void:
	_ensure(action)
	var e := InputEventJoypadButton.new()
	e.device = ALL_DEVICES
	e.button_index = button
	InputMap.action_add_event(action, e)


func _joy_axis(action: String, axis: JoyAxis, direction: float) -> void:
	_ensure(action)
	var e := InputEventJoypadMotion.new()
	e.device = ALL_DEVICES
	e.axis = axis
	e.axis_value = direction
	InputMap.action_add_event(action, e)
