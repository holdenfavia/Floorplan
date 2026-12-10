# Floorplan

A slow, grounded, top-down 2v2 room-clearing shooter that runs in the **web browser**.
It's written in **TypeScript** and drawn with the browser's built-in canvas, so there's no engine to install.

Right now it's a **combat prototype**: one test building, two players on one computer (split screen),
vision cones that walls block, and guns that kill in one or two hits. It's for tuning how fights *feel*
before adding online play. All the art is placeholder shapes.

---

## Run it on your computer (localhost)

You need **Node.js** once. Download the **LTS** version from https://nodejs.org and install it with the default options.

Then open **Terminal** (Mac) or **PowerShell** (Windows) and paste these lines one at a time:

```
git clone https://github.com/holdenfavia/Floorplan.git
cd Floorplan
npm install
npm run dev
```

Your browser opens the game at **http://localhost:5173**. Click the game once so it gets your keyboard.
While `npm run dev` is running, saving any file reloads the game instantly. Press **Ctrl+C** in the terminal to stop it.

Next time you only need:

```
cd Floorplan
git pull
npm run dev
```

(If you already cloned the repo before, skip `git clone` and start from `cd Floorplan` + `git pull`.
If `git` isn't found, install it from https://git-scm.com, or clone with GitHub Desktop instead.)

## Controls

The screen is split: **left half is Player 1 (Blue)**, **right half is Player 2 (Orange)**.

| Action | Player 1 (keyboard + mouse) | Player 2 (gamepad) | Player 2 (no gamepad: keys) |
|---|---|---|---|
| Move | W A S D | Left stick | I J K L |
| Aim | Mouse | Right stick | Left / Right arrows turn |
| Fire | Left click | Right trigger | Up arrow |
| Steady aim (slower, more accurate, longer but narrower view) | Right click (hold) | Left trigger | U (hold) |
| Reload | R | X / Square | Down arrow |
| Switch gun | Q | Y / Triangle | P |
| Open / close door | E | A / Cross | O |

**Backspace** resets the score. For a gamepad, press any button on it after the page loads so the browser notices it.

## How the combat works

- **Slow movement.** You walk at a deliberate pace, slower still while steadying your aim. Your gun has a maximum turn speed, so you can't snap 180° instantly.
- **Vision.** You only see inside your vision cone (plus a small circle right around you). Walls, crates and closed doors block vision. Enemies you can't see are hidden on your half of the screen. Gunfire tracers are always visible, so shooting gives away your position.
- **Accuracy settles.** Moving, turning and shooting make you unsteady; stand still for a moment and your aim settles. The circle at your crosshair shows where your next bullet can land.
- **Lethal guns.** Everyone has 100 health.
  - **Carbine**: 55 damage (two hits), 8 rounds, 2 s reload.
  - **Marksman rifle**: 100 damage (one hit), 4 rounds, 3 s reload, very inaccurate on the move.
- **Recoil** kicks your aim sideways each shot and recovers over a fraction of a second.
- **Rounds.** When a whole team is down, the other team scores and a new round starts 3 seconds later.
- **Cover.** Grey walls, brown crates and doors block everything. Green counters are **low cover**: they block movement but you can see and shoot over them.

## Tuning things (good first edits)

Open the folder in a code editor (VS Code is free: https://code.visualstudio.com). With `npm run dev` running, every save reloads the game.

- **Guns**: `src/sim/weapons.ts`. Each number has a comment explaining it.
- **Player speed, turn speed, vision**: `src/sim/tuning.ts`.
- **The map**: `src/sim/map.ts`. Walls are listed as `wall(x0, y0, x1, y1)` (corner to corner), cover as `box(centerX, centerY, width, height)`. The map is 1600 x 1000 units.
- **Controls**: `src/client/input.ts`.

## Project layout

```
index.html              The page that holds the game
src/sim/                The game rules: no drawing, no keyboard. A server can run this same code.
  game.ts               Movement, shooting, health, doors, rounds, line of sight
  weapons.ts tuning.ts map.ts geometry.ts types.ts
src/client/             The browser side
  main.ts               Split screen, cameras, the game loop
  input.ts              Keyboard / mouse / gamepad -> InputState
  render.ts             Drawing: map, players, fog of war, HUD
```

Other commands: `npm run build` checks the types and makes a finished version in `dist/` that any static web host can serve.
`npm run typecheck` only checks for code mistakes.

## Ready for online play later

- The rules in `src/sim` never touch the keyboard or screen. Each tick they get one `InputState` per player and advance the game by a fixed 1/60 s.
- Online, each browser sends its `InputState` to a Node.js server over a WebSocket. The server runs the same `Game` code (it's the only one that decides hits and deaths) and sends the state back.
- Everything in `Game` is plain data, so it can be sent as JSON.
