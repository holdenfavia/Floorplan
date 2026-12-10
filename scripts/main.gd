extends Control
## Runs a local split-screen match.
## - Spawns the players (see player_setup below).
## - Gives each half of the screen its own camera, fog of war and HUD.
## - Runs rounds: when only one team is left standing, it scores and a new round starts.

const PLAYER_SCENE := preload("res://scenes/player.tscn")
const TEAM_NAMES: Array[String] = ["Blue", "Orange"]
const ROUND_RESTART_DELAY := 3.0
const CAMERA_LOOKAHEAD := 110.0

const HINTS: Array[String] = [
	"P1  WASD move · Mouse aim · Left click fire · Right click steady aim · R reload · Q swap gun · E door",
	"P2  Gamepad: L-stick move · R-stick aim · RT fire · LT steady · X reload · Y swap · A door\n" +
	"     Keys: IJKL move · ←/→ turn · ↑ fire · U steady · ↓ reload · P swap · O door",
]

## Who plays. Each entry becomes one Player. For 2v2, add two more entries here
## (only the first two get their own half of the screen when playing on one computer).
var player_setup: Array[Dictionary] = [
	{"name": "P1", "team": 0, "prefix": "p1_", "scheme": LocalInput.Scheme.KEYBOARD_MOUSE, "spawn": "BlueSpawn"},
	{"name": "P2", "team": 1, "prefix": "p2_", "scheme": LocalInput.Scheme.GAMEPAD_OR_KEYS, "spawn": "OrangeSpawn"},
]

var players: Array[Player] = []
var scores: Array[int] = [0, 0]
var round_number := 0
var round_active := false

var _message_id := 0

@onready var _containers: Array = [$Split/View1, $Split/View2]
@onready var _viewports: Array = [$Split/View1/SubViewport, $Split/View2/SubViewport]
@onready var _room = $Split/View1/SubViewport/World/Room
@onready var _players_node: Node2D = $Split/View1/SubViewport/World/Players
@onready var _overlays_node: Node2D = $Split/View1/SubViewport/World/Overlays
@onready var _message: Label = $MessageLayer/Message


func _enter_tree() -> void:
	# Both halves of the screen look at the same game world.
	$Split/View2/SubViewport.world_2d = $Split/View1/SubViewport.world_2d


func _ready() -> void:
	Input.set_default_cursor_shape(Input.CURSOR_CROSS)
	for i in player_setup.size():
		_spawn_player(i, player_setup[i])
	for v in _viewports.size():
		_setup_view(v)
	_style_label(_message, 36)
	_start_round()


func _spawn_player(index: int, cfg: Dictionary) -> void:
	var p: Player = PLAYER_SCENE.instantiate()
	p.name = cfg.name
	p.player_index = index
	p.team = cfg.team
	p.display_name = cfg.name
	var input := LocalInput.new()
	input.name = "LocalInput"
	input.scheme = cfg.scheme
	input.prefix = cfg.prefix
	if index < _viewports.size():
		input.mouse_container = _containers[index]
		input.mouse_viewport = _viewports[index]
	p.add_child(input)
	p.input_source = input
	_players_node.add_child(p)
	p.died.connect(_on_player_died)
	players.append(p)


func _setup_view(v: int) -> void:
	var overlay := ViewerOverlay.new()
	overlay.name = "Overlay%d" % (v + 1)
	overlay.player = players[v] if v < players.size() else null
	overlay.visibility_layer = Layers.render_view(v)
	_overlays_node.add_child(overlay)
	var hud: CanvasLayer = _viewports[v].get_node("Hud")
	_style_label(hud.get_node("Status"), 18)
	var hint: Label = hud.get_node("Hint")
	_style_label(hint, 13)
	hint.modulate.a = 0.7
	hint.text = HINTS[v] if v < HINTS.size() else ""


func _process(_delta: float) -> void:
	for v in _viewports.size():
		if v >= players.size():
			continue
		var viewer := players[v]
		var viewport: SubViewport = _viewports[v]
		viewport.canvas_cull_mask = _visible_layers_for(viewer, v)
		var camera: Camera2D = viewport.get_node("Camera")
		camera.global_position = viewer.global_position + Vector2.from_angle(viewer.aim_angle) * CAMERA_LOOKAHEAD
		var status: Label = viewport.get_node("Hud/Status")
		status.text = _hud_text(viewer)
		status.position = Vector2(16, viewport.size.y - status.size.y - 16)
	_message.position = Vector2((size.x - _message.size.x) / 2.0, size.y * 0.25)


## Which render layers this half of the screen draws: the world, its own fog, and only the
## players its owner can actually see (teammates are always shown; dead players see everyone).
func _visible_layers_for(viewer: Player, view_index: int) -> int:
	var mask := Layers.RENDER_WORLD | Layers.render_view(view_index)
	for p in players:
		if p == viewer or p.team == viewer.team or not viewer.alive or viewer.can_see_player(p):
			mask |= Layers.render_player(p.player_index)
	return mask


func _hud_text(p: Player) -> String:
	var lines := PackedStringArray()
	lines.append("%s  ·  %s team" % [p.display_name, TEAM_NAMES[p.team]])
	lines.append("Health %d" % ceili(p.health) if p.alive else "DOWN - wait for the next round")
	var w := p.weapon()
	if w != null:
		var status := ""
		if p.reload_left > 0.0:
			status = "   reloading %d%%" % int(100.0 * (1.0 - p.reload_left / w.reload_time))
		elif p.equip_left > 0.0:
			status = "   switching"
		lines.append("%s   %d / %d%s" % [w.display_name, p.ammo[p.weapon_index], w.magazine_size, status])
	lines.append("Score   Blue %d : %d Orange" % [scores[0], scores[1]])
	return "\n".join(lines)


# --- Rounds --------------------------------------------------------------------

func _start_round() -> void:
	round_number += 1
	for i in players.size():
		var spawn: Marker2D = _room.get_spawn(player_setup[i].spawn)
		players[i].respawn(spawn.global_position, spawn.global_rotation)
	for door in get_tree().get_nodes_in_group("doors"):
		door.reset()
	for v in _viewports.size():
		var camera: Camera2D = _viewports[v].get_node("Camera")
		if v < players.size():
			camera.global_position = players[v].global_position
		camera.reset_smoothing()
	round_active = true
	_show_message("Round %d" % round_number, 1.5)


func _on_player_died(_player: Player, _killer: Player) -> void:
	if not multiplayer.is_server() or not round_active:
		return
	var teams_alive := {}
	for p in players:
		if p.alive:
			teams_alive[p.team] = true
	if teams_alive.size() > 1:
		return
	round_active = false
	if teams_alive.size() == 1:
		var winner: int = teams_alive.keys()[0]
		scores[winner] += 1
		_show_message("%s team wins the round" % TEAM_NAMES[winner])
	else:
		_show_message("Draw")
	var this_round := round_number
	await get_tree().create_timer(ROUND_RESTART_DELAY).timeout
	if this_round == round_number:  # Not already restarted with Backspace.
		_start_round()


func _show_message(text: String, duration := 0.0) -> void:
	_message_id += 1
	var id := _message_id
	_message.text = text
	_message.visible = true
	if duration > 0.0:
		await get_tree().create_timer(duration).timeout
		if id == _message_id:
			_message.visible = false


func _input(event: InputEvent) -> void:
	var key := event as InputEventKey
	if key == null or not key.pressed or key.echo:
		return
	if key.keycode == KEY_ESCAPE:
		get_tree().quit()
	elif key.keycode == KEY_BACKSPACE:
		scores = [0, 0]
		round_number = 0
		_start_round()


func _style_label(label: Label, font_size: int) -> void:
	label.add_theme_font_size_override("font_size", font_size)
	label.add_theme_constant_override("outline_size", 5)
	label.add_theme_color_override("font_outline_color", Color.BLACK)
