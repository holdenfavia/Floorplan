class_name Player
extends CharacterBody2D
## One soldier.
##
## All gameplay happens in simulate(), which only reads a PlayerInputState. That split is what
## makes online play easy to add later: the server runs simulate() with input received over the
## network instead of from this computer's keyboard. Anything that decides an outcome (damage,
## deaths, doors) checks multiplayer.is_server(), which is always true when playing locally.

signal died(player: Player, killer: Player)

const RADIUS := 14.0
const TEAM_COLORS: Array[Color] = [Color(0.3, 0.55, 1.0), Color(1.0, 0.55, 0.2)]
const DOOR_REACH := 70.0
const GUN_LENGTH := 16.0
const DEFAULT_WEAPONS := [preload("res://weapons/carbine.tres"), preload("res://weapons/marksman.tres")]

@export var player_index := 0
@export var team := 0
@export var display_name := "P1"

@export_group("Movement")
@export var move_speed := 130.0             ## Units per second. Slow and deliberate.
@export var steady_move_multiplier := 0.45  ## Speed multiplier while steadying your aim.
@export var acceleration := 900.0
@export var max_turn_speed_deg := 400.0     ## How fast you can swing your gun around.

@export_group("Health")
@export var max_health := 100.0

@export_group("Vision")
@export var fov_deg := 100.0
@export var steady_fov_deg := 60.0
@export var vision_range := 950.0
@export var steady_vision_range := 1250.0
@export var peripheral_radius := 60.0  ## You always sense this close around you, even behind.

@export_group("Weapons")
@export var weapons: Array[WeaponData] = []  ## Left empty = carbine + marksman rifle.

var input_source: LocalInput
var input_state := PlayerInputState.new()

var health := 100.0
var alive := true
var aim_angle := 0.0       ## Where the gun actually points (turn speed limited).
var aim_point := Vector2.ZERO
var recoil_offset := 0.0   ## Extra sideways angle from recoil, recovers over time.
var instability := 0.0     ## 0 = settled, 1 = wildly inaccurate. See WeaponData.
var steady := false
var weapon_index := 0
var ammo: Array[int] = []
var reload_left := 0.0
var equip_left := 0.0
var cooldown := 0.0

var _hit_flash := 0.0


func _ready() -> void:
	add_to_group("players")
	if weapons.is_empty():
		for w in DEFAULT_WEAPONS:
			weapons.append(w)
	visibility_layer = Layers.render_player(player_index)
	collision_layer = Layers.PLAYERS
	collision_mask = Layers.WALLS | Layers.PLAYERS | Layers.LOW_COVER
	motion_mode = MOTION_MODE_FLOATING
	health = max_health
	_refill_ammo()


func _physics_process(delta: float) -> void:
	if input_source != null:
		input_state = input_source.gather(self)
	simulate(input_state, delta)
	_hit_flash = maxf(_hit_flash - delta, 0.0)
	queue_redraw()


func simulate(inp: PlayerInputState, delta: float) -> void:
	if not alive:
		velocity = Vector2.ZERO
		return
	steady = inp.steady
	aim_point = global_position + inp.aim_dir * inp.aim_distance

	# Turn toward the aim direction, but no faster than max_turn_speed_deg.
	var max_step := deg_to_rad(max_turn_speed_deg) * delta
	var step := clampf(angle_difference(aim_angle, inp.aim_dir.angle()), -max_step, max_step)
	aim_angle = wrapf(aim_angle + step, -PI, PI)

	# Move.
	var speed := move_speed * (steady_move_multiplier if steady else 1.0)
	velocity = velocity.move_toward(inp.move.limit_length(1.0) * speed, acceleration * delta)
	move_and_slide()

	if inp.interact_pressed:
		_try_interact()
	_update_weapon(inp, delta, absf(step))


# --- Weapons -----------------------------------------------------------------

func weapon() -> WeaponData:
	return weapons[weapon_index] if weapon_index < weapons.size() else null


## Current cone of fire, in radians (full width).
func current_spread() -> float:
	var w := weapon()
	if w == null:
		return 0.0
	var deg := w.base_spread_deg + w.max_extra_spread_deg * instability
	if steady:
		deg *= w.steady_spread_multiplier
	return deg_to_rad(deg)


func _update_weapon(inp: PlayerInputState, delta: float, turned: float) -> void:
	var w := weapon()
	if w == null:
		return
	cooldown = maxf(cooldown - delta, 0.0)
	recoil_offset = move_toward(recoil_offset, 0.0, deg_to_rad(w.recoil_recovery_deg_per_sec) * delta)

	# Settle over time, but never below what your current movement allows.
	var move_floor := w.move_instability * clampf(velocity.length() / move_speed, 0.0, 1.0)
	instability = maxf(instability - delta / w.settle_time, move_floor)
	instability = minf(instability + turned * w.turn_instability, 1.0)

	if inp.swap_pressed and weapons.size() > 1:
		_swap()
		return
	if equip_left > 0.0:
		equip_left -= delta
		return
	if reload_left > 0.0:
		reload_left -= delta
		if reload_left <= 0.0:
			ammo[weapon_index] = w.magazine_size
		return
	if inp.reload_pressed and ammo[weapon_index] < w.magazine_size:
		reload_left = w.reload_time
		return

	var wants_fire := inp.fire_held if w.automatic else inp.fire_pressed
	if wants_fire and cooldown <= 0.0:
		if ammo[weapon_index] > 0:
			_fire(w)
		else:
			reload_left = w.reload_time  # Dry trigger pull starts a reload.


func _swap() -> void:
	weapon_index = (weapon_index + 1) % weapons.size()
	reload_left = 0.0
	cooldown = 0.0
	equip_left = weapon().equip_time
	instability = minf(instability + 0.3, 1.0)


func _fire(w: WeaponData) -> void:
	ammo[weapon_index] -= 1
	cooldown = w.fire_interval
	# Random angle inside the cone (more likely near the middle).
	var angle := aim_angle + recoil_offset + (randf() - randf()) * current_spread() * 0.5
	_resolve_shot(global_position, angle, w)
	instability = minf(instability + w.shot_instability, 1.0)
	var kick := deg_to_rad(w.recoil_kick_deg)
	recoil_offset = clampf(recoil_offset + kick * (1.0 if randf() < 0.5 else -1.0), -kick * 3.0, kick * 3.0)


## Hitscan: the bullet arrives instantly along a ray.
## For online play this becomes a server RPC; clients only draw the tracer.
func _resolve_shot(origin: Vector2, angle: float, w: WeaponData) -> void:
	var dir := Vector2.from_angle(angle)
	var to := origin + dir * w.max_range
	var query := PhysicsRayQueryParameters2D.create(origin, to, Layers.WALLS | Layers.PLAYERS, [get_rid()])
	var hit := get_world_2d().direct_space_state.intersect_ray(query)
	var end := to
	var hit_player := false
	if not hit.is_empty():
		end = hit.position
		var target = hit.collider
		if target is Player:
			hit_player = true
			if multiplayer.is_server():
				target.take_damage(w.damage, self)
	var muzzle := origin + dir * minf(RADIUS + GUN_LENGTH, origin.distance_to(end))
	Tracer.spawn(get_tree(), muzzle, end, hit_player)


func _refill_ammo() -> void:
	ammo.clear()
	for w in weapons:
		ammo.append(w.magazine_size)


# --- Health ------------------------------------------------------------------

func take_damage(amount: float, attacker: Player) -> void:
	if not alive:
		return
	health -= amount
	_hit_flash = 0.12
	if health <= 0.0:
		health = 0.0
		alive = false
		set_deferred("collision_layer", 0)
		died.emit(self, attacker)


func respawn(at: Vector2, facing: float) -> void:
	global_position = at
	velocity = Vector2.ZERO
	aim_angle = facing
	aim_point = at + Vector2.from_angle(facing) * 200.0
	health = max_health
	alive = true
	collision_layer = Layers.PLAYERS
	weapon_index = 0
	reload_left = 0.0
	equip_left = 0.0
	cooldown = 0.0
	instability = 0.0
	recoil_offset = 0.0
	_refill_ammo()
	if input_source != null:
		input_source.reset_aim(Vector2.from_angle(facing))


func _try_interact() -> void:
	var best: Door = null
	var best_distance := DOOR_REACH
	for node in get_tree().get_nodes_in_group("doors"):
		var door := node as Door
		var d := global_position.distance_to(door.global_position)
		if d < best_distance:
			best = door
			best_distance = d
	if best != null and multiplayer.is_server():
		best.toggle()


# --- Vision ------------------------------------------------------------------

func current_fov() -> float:
	return deg_to_rad(steady_fov_deg if steady else fov_deg)


func current_vision_range() -> float:
	return steady_vision_range if steady else vision_range


## True if any part of the other player is inside our vision cone with no wall in between.
func can_see_player(other: Player) -> bool:
	var side := (other.global_position - global_position).orthogonal().normalized() * RADIUS * 0.8
	return can_see_point(other.global_position) \
		or can_see_point(other.global_position + side) \
		or can_see_point(other.global_position - side)


func can_see_point(point: Vector2) -> bool:
	var to := point - global_position
	var dist := to.length()
	if dist > peripheral_radius:
		if dist > current_vision_range():
			return false
		if absf(angle_difference(aim_angle, to.angle())) > current_fov() * 0.5:
			return false
	var query := PhysicsRayQueryParameters2D.create(global_position, point, Layers.WALLS)
	return get_world_2d().direct_space_state.intersect_ray(query).is_empty()


# --- Drawing (placeholder art) -------------------------------------------------

func _draw() -> void:
	var color: Color = TEAM_COLORS[team % TEAM_COLORS.size()]
	if not alive:
		draw_circle(Vector2.ZERO, RADIUS, color.darkened(0.7))
		var r := RADIUS * 0.6
		draw_line(Vector2(-r, -r), Vector2(r, r), Color(0.8, 0.2, 0.2), 3.0)
		draw_line(Vector2(-r, r), Vector2(r, -r), Color(0.8, 0.2, 0.2), 3.0)
		return
	if _hit_flash > 0.0:
		color = Color.WHITE
	var dir := Vector2.from_angle(aim_angle + recoil_offset)
	draw_line(dir * 4.0, dir * (RADIUS + GUN_LENGTH), Color(0.12, 0.12, 0.12), 5.0)
	draw_circle(Vector2.ZERO, RADIUS, color)
	draw_arc(Vector2.ZERO, RADIUS, 0.0, TAU, 24, color.darkened(0.5), 2.0)
	# Reload / weapon switch progress ring.
	var w := weapon()
	if w != null and (reload_left > 0.0 or equip_left > 0.0):
		var progress := 1.0 - (reload_left / w.reload_time if reload_left > 0.0 else equip_left / w.equip_time)
		draw_arc(Vector2.ZERO, RADIUS + 5.0, -PI / 2.0, -PI / 2.0 + TAU * progress, 32, Color(1, 1, 1, 0.8), 2.0)
	draw_string(ThemeDB.fallback_font, Vector2(-30, -RADIUS - 10), display_name,
		HORIZONTAL_ALIGNMENT_CENTER, 60, 13, Color(1, 1, 1, 0.85))
