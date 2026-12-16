# Floorplan

A slow, grounded, top-down 2v2 room-clearing shooter that you play **online in the web browser**.
It's written in **TypeScript**: the browser draws the game, and a small **Node.js game server** runs the match.

Right now it's a **combat prototype**: lobbies with 2-digit codes, up to four players per lobby (two teams), a new randomly generated house every round, vision cones
that walls block, and guns that kill in one or two hits. All the art is placeholder shapes.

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

This starts the game server and the game together, and your browser opens **http://localhost:5173**.
Type a name and click **Create lobby**. You get a **2-digit lobby code** (like `47`).
Friends type that code on the menu and click **Join lobby** (or open the link the lobby screen shows).
Pick teams with **Switch team**, then the host clicks **Start match**. Press **Esc** in a match to leave.
Every lobby plays its own separate match, and a code is freed as soon as everyone leaves its lobby.

- **Testing alone:** open a second browser tab at the same address and join your own code. Put that tab on the other team.
- **Friends on the same Wi-Fi:** the terminal prints a `Network:` address like `http://192.168.1.20:5173`. They open that.
- **Friends anywhere:** put it on Fly.io (below).

While `npm run dev` is running, saving any file reloads the game and restarts the server. Press **Ctrl+C** in the terminal to stop it.

Next time you only need `cd Floorplan`, `git pull`, `npm install` and `npm run dev`.
(If `git` isn't found, install it from https://git-scm.com, or clone with GitHub Desktop.)

## Put it online with Fly.io

Fly.io runs the game server on the internet so anyone can join at a link like `https://floorplan.fly.dev`.
The server goes to sleep when nobody is playing, so a small game like this costs little or nothing
(check Fly.io's current pricing).

**First time (about 10 minutes):**

1. Make an account at https://fly.io (it asks for a card).
2. Install the Fly command line tool. Mac: `brew install flyctl`. Windows (PowerShell): `iwr https://fly.io/install.ps1 -useb | iex`. Then close and reopen the terminal.
3. In the `Floorplan` folder, run:
   ```
   fly auth login
   fly apps create floorplan
   fly deploy --ha=false
   ```
   The app is already created as `floorplan`, so skip `fly apps create` if it says the name is yours. To use a different name, change the `app = ...` line at the top of `fly.toml`.
4. When it finishes it prints your address, for example `https://floorplan.fly.dev`. Send that link to friends.

`--ha=false` matters: the match lives in one server's memory, so there must be exactly one server.

**Deploy automatically every time `main` changes (optional):**

1. Run `fly tokens create deploy` and copy the long token it prints.
2. On GitHub: the repo, then **Settings → Secrets and variables → Actions → New repository secret**. Name it `FLY_API_TOKEN` and paste the token.
3. From then on, merging a pull request into `main` updates the live game within a few minutes (see the **Actions** tab).

## Controls

| Action | Keyboard + mouse | Gamepad |
|---|---|---|
| Move | W A S D | Left stick |
| Aim | Mouse | Right stick |
| Fire | Left click | Right trigger |
| Steady aim (slower, more accurate, longer but narrower view) | Right click (hold) | Left trigger |
| Reload | R | X / Square |
| Switch gun | Q | Y / Triangle |
| Open / close door | E | A / Cross |
| Throw grenade | G | RB / R1 |
| Use gadget 1 | F | LB / L1 |
| Use gadget 2 | T | B / Circle |

These are the default keys. Change any of them on the home screen's **Keybinds** tab (or Esc → **Keybinds** during a match); they're saved in your browser.

**Phone and iPad (claw grip):** turn on **Settings → Gameplay → Touch controls** (off by default). Hold the device sideways with both hands. Thumbs: the left stick moves, the right stick aims (push it further to look further; let go and your aim stays put). Index fingers in the top corners: FIRE (right) and STEADY (left), with SWAP and RELOAD just below them. DOOR, MELEE, NADE, GADGET 1 and GADGET 2 sit by your right thumb. The II button at the top opens the menu.

Click the game once so it gets your keyboard. For a gamepad, press any button on it after the page loads so the browser notices it.

## How a match works

- Up to **four players**. Each new player joins the team with fewer people (Blue or Orange).
- When a whole team is down, the other team scores and a new round starts 3 seconds later. Dead players spectate and can see everyone.
- If you join between rounds, you spawn at the start of the next round.

## Training range (play alone)

Click **Training range** on the menu. You start on a concrete plaza between three areas:

- **Firing range** (west): five lanes of paper targets at 10, 20 and 30 m, plus one that walks side to side. They pop back up 2 seconds after you drop them.
- **Armory** (north east): a hand-made building with a garage, a gun cage you can see into through the mesh, a vault, a long corridor, a lobby, a briefing room and an office.
- **House** (south east): a big random house, about 10 rooms. **New random house** builds a different one.

Walk up to a **green terminal** and press **E** (or use the buttons in the **Esc** menu) to fill a building with enemies, clear them,
or change the settings. A clock runs until the building is clear, and your best time is kept.

| Enemy | Moves? | What it does |
|---|---|---|
| Paper target | no | Range only. Never shoots. |
| Guard | no | Holds an angle on a door, scanning a little. Shoots when it sees you. |
| Patrol | yes | Walks a route (e.g. the armory corridor). Stops and shoots when it sees you. |
| Hunter | yes | Wanders near its spot; hears your shots and comes looking, opening doors. |

**Enemy mix**: *Still only* (all guards), *Mixed* (guards, patrols and a few hunters) or *Moving only*.
**Difficulty** changes how fast they react, turn and aim (tuning in `BOT_LEVELS` in `src/sim/training.ts`).
Loadout changes in training apply right away, and grenades refill each time you fill a building.

## Game modes

The host picks a mode in the lobby (and can end a match from the Esc menu to go back and pick another).

- **Elimination**: one life each, last team standing wins the round. Plays forever.
- **Search and Destroy**: one life per round, first to 4 round wins. You start with $1000 and earn money each round (win, loss, kills); your loadout is bought at the start of each round, and survivors keep their guns.
- **Bomb Defuse**: attackers hold E inside site A or B for 3s to plant; the bomb goes off after 40s unless a defender holds E on it for 5s. Sides swap every round. First to 4.
- **Hostage Rescue**: attackers press E next to the hostage to lead them, then walk them to the WAY OUT circle. Sides swap every round. First to 4.
- **Gun Game**: every kill moves you to the next of the 14 guns. A kill with the last gun wins. Respawns on.
- **One in the Chamber**: a pistol with one bullet that always kills; a kill gives you another. Out of bullets, left click knifes. 3 lives each.
- **Last Stand** (co-op): everyone starts in the house and holds it against waves of bots (the training range bots, in `src/sim/bots.ts`) coming in from the yard. Each wave has more bots, better guns and sharper aim. Clear a wave and everyone gets back up. If you're all down at once, you're overrun and it starts again from wave 1.

In Bomb Defuse and Hostage Rescue attackers and defenders get different gadgets (two each): attackers pick two from the breaching charge, decoy and **door camera** (slide it under a door, then aim at it to see a narrow fixed slice straight into the room beyond, for 8s); defenders pick two from the motion sensor, **barricade** (boards up a door so only a breaching charge gets through) and **trip alarm** (marks enemies who walk past it).

All mode tuning (round times, money, prices, the Gun Game ladder) is in `src/sim/modes.ts`.

## How the combat works

- **Slow movement.** You walk at a deliberate pace, slower still while steadying your aim. Your gun has a maximum turn speed, so you can't snap 180° instantly.
- **Vision.** You only see inside your vision cone (plus a small circle right around you). Walls, crates and closed doors block vision. Enemies you can't see aren't shown (the server doesn't even send them). Gunfire tracers are always visible, so shooting gives away your position.
- **Accuracy settles.** Moving, turning and shooting make you unsteady; stand still for a moment and your aim settles. The circle at your crosshair shows where your next bullet can land.
- **Lethal guns.** Everyone has 100 health.
  - **Loadout**: pick a main gun, a pistol, a grenade and two different gadgets on the Loadout screen. Open it from the home screen's **Loadouts** tab, the lobby or the Esc menu. You can keep three preferred loadouts; the one you pick is what you take into every lobby. They're saved in your browser; during a match it applies when you next spawn. Q swaps guns.
  - **Main guns**: Carbine, Marksman rifle, SMG, Burst PDW, Assault rifle, LMG, DMR, Pump shotgun, Slug shotgun, Double barrel, SPAS-12.
  - **Pistols**: Service pistol, Revolver, Machine pistol.
  - Every gun's numbers (damage, magazine, reload, accuracy, recoil, pellets, bursts, how much it slows you) are in `src/sim/weapons.ts`.
- **Grenades** (G, thrown to your crosshair, they bounce off walls and fly over low cover and windows): **Frag** explodes after 2.5s (walls stop the blast, it hurts teammates too). **Flashbang** blinds anyone who can see it; look away to shrug it off. **Smoke** makes a cloud nobody can see through for 14s (bullets still go through).
- **Gadgets** (F for the first, T for the second; you carry two different ones): **Breaching charge** sticks to the door or inside wall you're next to and after 2.5s blows the door off or a walk-through hole in the wall, hurting and stunning whoever is behind it (inside walls are paler drywall; outside brick walls can't be breached). **Motion sensor** flashes its whole zone red every 1.5s while an enemy is inside (it doesn't show where); the enemy who set it off sees the flash too (enemies can shoot it). **Decoy** fakes bursts of gunfire for 8s.
- Grenade and gadget numbers are in `src/sim/gear.ts`.
- **Recoil** kicks your aim sideways each shot and recovers over a fraction of a second.
- **Cover.** Grey walls, brown crates and doors block everything. Green counters are **low cover**: they block movement but you can see and shoot over them.
- **Sound.** Every gun, reload, footstep, door, grenade and hit makes a noise, coming from where it happened (left/right, near/far), dulled through walls and shut doors. Gunfire carries over the whole map; footsteps only a couple of rooms, and walking slowly while steadying your aim is much quieter. The server only sends you noises you're close enough to hear. Volumes are in Settings > Audio.

## Tuning things (good first edits)

Open the folder in a code editor (VS Code is free: https://code.visualstudio.com). With `npm run dev` running, every save reloads.

- **Guns**: `src/sim/weapons.ts`. Each number has a comment explaining it.
- **Player speed, turn speed, vision**: `src/sim/tuning.ts`.
- **Random houses**: `src/sim/housegen.ts`. The server makes a new house from a random number (the seed) every round and prints the seed. Room sizes, the furniture each room gets (`ROOM_ITEMS`) and the yard are all in there. Windows block walking but not seeing or shooting; tall furniture blocks seeing, low furniture doesn't.
- **The old hand-made test map**: `src/sim/map.ts` (also where the map format is described).
- **Controls**: `src/client/input.ts`; default keys in `src/client/keybinds.ts`.
- **Sounds**: which file each sound uses and which gunshot each gun uses: `src/client/sounds.ts`. How far each sound carries and how loud it is: `CARRY` in `src/client/audio.ts`. The files are in `public/sfx/` (all CC0 from Freesound, listed in `public/sfx/CREDITS.md`).
- **Home screen** (Play, Loadouts, Keybinds, Settings): `index.html`, `src/client/home.ts`, settings in `src/client/settings.ts`.

## Project layout

```
index.html              The page: join screen + the canvas the game is drawn on
src/sim/                The game rules, shared by the server and the browser. No drawing, no keyboard.
  game.ts               Movement, shooting, health, doors, rounds, line of sight, what each player may see
  protocol.ts           The messages the browser and server send each other
  housegen.ts           Random house generator (rooms, hallway, doors, windows, furniture, yard, spawns)
  trainingmap.ts        The training range map: firing range, hand-made armory, big random house, terminals
  training.ts           Training mode: enemy bots (guard, patrol, hunter, target), their path finding, terminals
  sound.ts              Sound events: what makes a noise and how far away it can be heard
  weapons.ts tuning.ts map.ts geometry.ts types.ts
src/client/             The browser side
  main.ts               Connects, sends your input, smooths movement, camera
  net.ts                The WebSocket connection
  input.ts              Keyboard / mouse / gamepad / touch -> InputState
  touch.ts              On-screen claw-grip controls for phones and tablets (Settings toggle)
  render.ts             Drawing: map, players, fog of war, HUD, scoreboard
  audio.ts sounds.ts    Game sound: positional playback (Web Audio) and the list of sound files
public/sfx/             The sound files (CC0) and their credits
server/index.ts         The game server: runs the match 60 times a second, sends each player 30 updates a second
Dockerfile, fly.toml    How Fly.io builds and runs it
```

Other commands: `npm run build` checks the code and builds the browser part into `dist/`. `npm start` runs the server
serving that build on one port (this is what Fly.io runs).

## How the online part works

- Each browser sends its **input** (keys, aim) 60 times a second. It never says "I hit someone"; the **server decides** everything.
- The server runs the same rules in `src/sim` and sends each player a **snapshot** 30 times a second.
- **Server-side fog of war:** a snapshot only contains enemies that player can actually see, so nobody can cheat by reading network traffic.
- Other players are drawn 0.1 s in the past and smoothly blended between snapshots. Your own player uses the newest data.

## Moderator tools

Only someone with the secret moderator key can use them.

1. In the Fly.io dashboard, open the **floorplan** app, go to **Secrets**, and add a secret named `MOD_KEY`
   with a long password only you know. Fly restarts the game with it.
2. Open the game once with `https://floorplan.fly.dev/?mod=YOUR_KEY`. The browser remembers the key and
   hides it from the address bar. Do this on each device you play on. `?mod=off` forgets it.
3. In any lobby or match, type `/help` in chat. Commands only you see: `/kick`, `/ban`, `/mute`, `/host`,
   `/end`, `/lobbies`, `/goto`, `/close`, `/announce`, and in a match `/doors`, `/windows`, `/walls`,
   `/hotbox`, `/chaos`. Bans and mutes last until the server restarts (every deploy restarts it).
