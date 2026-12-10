class_name WeaponData
extends Resource
## All the tuning numbers for one gun. Each gun is a .tres file in the weapons/ folder:
## double-click it in Godot and change the values in the Inspector.
##
## Accuracy model: every player has an "instability" value from 0 (fully settled) to 1.
## Moving, turning and shooting raise it; standing still lets it fall back to 0 over settle_time.
## Spread = base_spread + max_extra_spread * instability (then x steady_spread_multiplier when steadying).

@export var display_name := "Gun"

@export_group("Damage")
@export var damage := 55.0         ## Players have 100 health, so 55 = two hits, 100 = one hit.
@export var max_range := 1600.0

@export_group("Handling")
@export var automatic := false     ## Hold the trigger to keep firing?
@export var fire_interval := 0.18  ## Seconds between shots.
@export var magazine_size := 8
@export var reload_time := 2.0
@export var equip_time := 0.5      ## Seconds before you can shoot after switching to it.

@export_group("Accuracy")
@export var base_spread_deg := 1.0       ## Cone of fire when fully settled.
@export var max_extra_spread_deg := 10.0 ## Extra cone at full instability.
@export var settle_time := 0.5           ## Seconds to settle from fully unstable.
@export var move_instability := 0.7      ## Instability while moving at full speed.
@export var turn_instability := 0.35     ## Instability added per radian you turn.
@export var shot_instability := 0.3      ## Instability added by each shot.
@export var steady_spread_multiplier := 0.5

@export_group("Recoil")
@export var recoil_kick_deg := 2.0          ## Each shot knocks your aim sideways this much.
@export var recoil_recovery_deg_per_sec := 10.0
