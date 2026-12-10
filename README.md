# Floorplan

A slow, grounded, top-down 2v2 room-clearing shooter, made with **Godot 4** (standard version, GDScript).

Right now this is a **combat prototype**: one test building, two players on one computer (split screen),
vision cones that walls block, and guns that kill in one or two hits. It's here so we can tune how
fights *feel* before adding online play.

All the art is placeholder shapes drawn in code.

---

## Getting it running (first time)

You need two free programs: **Godot 4** (4.5 or newer, the standard version, not .NET) and **GitHub Desktop**.

1. **Clone the repo with GitHub Desktop**
   1. Open GitHub Desktop and sign in with your GitHub account.
   2. Click **File → Clone repository…**, open the **GitHub.com** tab and pick `holdenfavia/Floorplan`.
   3. Pick a folder on your computer under **Local path** (for example `Documents/Floorplan`) and click **Clone**.
   4. While this is still on a branch (before the pull request is merged), use the **Current branch** button
      at the top of GitHub Desktop to switch to `claude/project-thread-p1nysz`.
2. **Open it in Godot**
   1. Open Godot. The **Project Manager** window appears.
   2. Click **Import** (top left), browse to the folder you just cloned, select the `project.godot` file and click **Open**,
      then **Import** (or **Import & Edit**).
   3. The first time, Godot spends a few seconds importing. That's normal.
3. **Play**: press **F5** (or the ▶ button at the top right). Press **Esc** to quit the game.

## Controls

The screen is split: **left half is Player 1 (Blue)**, **right half is Player 2 (Orange)**.

| Action | Player 1 (keyboard + mouse) | Player 2 (gamepad) | Player 2 (no gamepad: keys) |
|---|---|---|---|
| Move | W A S D | Left stick | I J K L |
| Aim | Mouse | Right stick | ← / → arrows turn |
| Fire | Left click | Right trigger | ↑ arrow |
| Steady aim (slower, more accurate, longer but narrower view) | Right click (hold) | Left trigger | U (hold) |
| Reload | R | X / Square | ↓ arrow |
| Switch gun | Q | Y / Triangle | P |
| Open / close door | E | A / Cross | O |

Other keys: **Backspace** resets the score, **Esc** quits.

## How the combat works

- **Slow movement.** You walk at a deliberate pace, slower still while steadying your aim. Your gun also has a maximum turn speed, so you can't snap 180° instantly.
- **Vision.** You only see inside your vision cone (plus a small circle right around you). Walls, crates and closed doors block vision. Enemies outside your view are hidden on your half of the screen. Gunfire tracers are always visible, so shooting gives away your position.
- **Accuracy settles.** Moving, turning and shooting make you unsteady; stand still for a moment and your aim settles. The circle at your crosshair shows where your next bullet can land.
- **Lethal guns.** Everyone has 100 health.
  - **Carbine**: 55 damage (two hits), 8 rounds, 2 s reload.
  - **Marksman rifle**: 100 damage (one hit), 4 rounds, 3 s reload, very inaccurate on the move.
- **Recoil** kicks your aim sideways each shot and recovers over a fraction of a second.
- **Rounds.** When a whole team is down, the other team scores and a new round starts 3 seconds later.
- **Cover.** Grey walls, brown crates and doors block everything. Green-ish counters are **low cover**: they block movement but you can see and shoot over them.

## Tuning things (good first edits)

- **Guns**: double-click `weapons/carbine.tres` or `weapons/marksman.tres` in Godot's **FileSystem** panel and change the numbers in the **Inspector** (hover a field to see what it does).
- **Player speed, turn speed, vision**: open `scenes/player.tscn`, click the **Player** node, change values in the Inspector (or edit the defaults at the top of `scripts/player.gd`).
- **The map**: open `scenes/room.tscn`. Every wall, crate and door is a node under `Walls` or `Doors`. Drag them in the 2D view, change their **Size** in the Inspector, or select one and press **Ctrl+D** to duplicate it. Tick **Low** on a wall to make it low cover.
- **Controls**: all key bindings are in `scripts/input_setup.gd`.

## Project layout

```
project.godot            Godot project file (open this)
scenes/main.tscn         Split screen, cameras, HUD (scripts/main.gd: spawning + rounds)
scenes/room.tscn         The test building
scenes/player.tscn       A player
scripts/player.gd        Movement, shooting, health, line of sight
scripts/local_input.gd   Turns keyboard/mouse/gamepad into a PlayerInputState
scripts/viewer_overlay.gd + vision.gd   Fog of war / vision cone drawing
scripts/wall.gd, door.gd Map pieces
weapons/*.tres           Gun stats
```

## Ready for online play later

The code is split so Godot's high-level multiplayer can be added without a rewrite:

- A player never reads the keyboard directly. `LocalInput` produces a `PlayerInputState` each physics tick and `Player.simulate()` only reads that. Online, each client sends its input state (`to_dict()`) to the server, and the server runs `simulate()`.
- Outcomes (damage, deaths, doors, scoring) are only decided when `multiplayer.is_server()` is true. That's always true offline, and it becomes the server's job online.
- Players are spawned from a list in `scripts/main.gd` (`player_setup`), which maps onto a `MultiplayerSpawner` later.
