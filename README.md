# Aegis Protocol

A single-player tactical capital-ship combat game in Three.js: slow, heavy warships,
directional shields, real-time power routing and broadsides. Zero build step:
plain HTML/CSS/ES modules, with Three.js loaded from a CDN through an import map.

## Play

ES modules don't load from `file://`, so serve the folder over HTTP:

- **GitHub Pages**: Settings → Pages → deploy from `main`, root. Then open `https://<user>.github.io/aegis-protocol/`.
- **Mobile editors**: use Acode's or Spck's built-in preview server.
- **Desktop**: `python3 -m http.server` in this folder, then open `http://localhost:8000`.

URL options: `?god` (invulnerable test ship), `?ship=artilleryCruiser` (or `dreadnought`, `aegisDestroyer`,
`tacticalCruiser`, `aegisCorvette`) to preselect a class, `?mode=survival` to preselect Wave Survival.
Open-world progress (credits, sector, ship, respawn point) is saved in the browser's localStorage.

`archive/milestone-1.html` is the original single-file prototype (flight + power routing only),
which still runs straight from a pasted file.

## Controls

| Action | Touch | Desktop |
|---|---|---|
| Thrust / turn | Left-side virtual stick | W/S, A/D |
| Ascend / descend | UP / DOWN | Space / Shift (or C) |
| Look & aim | Drag right side, pinch to zoom | Mouse (click to lock pointer), wheel |
| Plasma cannons | FIRE | Left click |
| Broadside | BRDSD | Right click or X |
| Guided launcher (torpedoes / missiles) | TORP | G |
| Active modules 1–4 | Module buttons | Q / E / R / F |
| Cruise drive | CRUISE | B |
| Sector map / next nav target | MAP / NAV | M / N |
| Dock / salvage (context) | Context button | H or Enter |
| Wingman orders | WING | Y |
| Cycle target lock | LOCK | Tab |
| Tactical zoom | ZOOM | Z |
| Route power | WEP / SHD / ENG / BAL | 1 / 2 / 3 / 4 |
| Pitch follows aim | PITCH button | T |
| Debug readout | DBG | F3 or P |

Route to a subsystem, then route to it again to push it to 100% and **overcharge** it:
WEP = piercing railgun, SHD = damage-absorbing barrier, ENG = emergency burn.

## Classes & modules

| Class | Role | Q | E | R | F |
|---|---|---|---|---|---|
| Dreadnought | Ultra-heavy brawler | Emergency Repair | Shield Bulwark | Broadside Overdrive | Flak Screen |
| Destroyer | Fast aggressor | Afterburner | Missile Swarm | Flak Screen | Emergency Repair |
| Artillery Cruiser | Long-range glass cannon | Siege Mode (toggle) | Scan Pulse | Emergency Warp | Emergency Repair |
| Tactical Cruiser | Support / electronic warfare | Repair Beam | Shield Drain Tether | Sensor Disruption | Shield Recharge |
| Corvette | Recon / flanker | Cloaking Field | Afterburner | Torpedo Run | Emergency Warp |

Modules are data in `js/config/modules.js` and drive a shared status-effect system
(speed, damage dealt/taken, cloak, anchor, marked, jammed, repair over time).

## Open world

Four sectors linked by jump gates: **Kepler's Reach** (home), **Halcyon Yards**, **Cinder Belt** and **Tempest Deep**,
in rising danger. Set a course on the map (or cycle NAV), engage the cruise drive (3 s spool, mass-locked near hostiles)
and the autopilot flies you there; it drops out on arrival and flies straight through jump gates.

Signals pop up while you explore:

- **Distress beacon**: save a freighter from pirates.
- **Faction skirmish**: fight alongside Aegis AI warships.
- **Bounty target**: a named elite with escorts.
- **Derelict hulk**: hold the context button nearby to salvage it, but it may be a trap.
- **Pirate ambush**: pirates can pull you out of cruise.

Dock at a station (⚓ on the map) to open the **drydock**:

- **Repair**: hull repairs cost credits; shields recharge free.
- **Hangar**: buy hulls and switch between the ones you own.
- **Loadout**: mount alternate primary weapons, and buy and fit modules into the Q/E/R/F slots from each class's pool.
- **Wingmen**: hire up to two AI escorts. They fly in formation and follow you through cruise and gates. They fight under orders (ENGAGE / FOCUS MY TARGET / FORM UP). A wingman that is destroyed is gone.
- **Missions**: the campaign log.

Docking also sets your respawn point.

## Campaign

Seven missions take you from a shakedown cruise in Kepler's Reach, through the Cinder Belt and Halcyon Yards, to a
showdown with Warlord Kessa Vane above the storms of Tempest Deep. The current objective shows in the HUD, and NAV
or the map will route you there, including which jump gates to take. Missions are data in `js/config/campaign.js`.

## Layout

```
index.html            HUD markup, import map, on-screen error reporter
css/hud.css
js/main.js            boot, game loop, player wiring, targeting
js/config/            game tuning, blueprints, weapons, factions, modules, sectors, economy, campaign
js/core/              utils, shared assets, input, camera rig, particle/bolt pools
js/ship/              ship entity, procedural ship factory, physics, power, shields, weapons
js/ai/                AI controller (drives ships through the same command interface as the player)
js/combat/            combat manager (hits, collisions, deaths), missiles, wave director, wingmen
js/campaign/          mission tracker (objectives, scripted assaults, gate routing)
js/world/             sector loader, planets, stations & jump gates, encounter director
js/ui/                HUD, sector map, drydock
```

## Milestones

1. ✅ Flight model, power routing, gunnery, touch + desktop controls
2. ✅ Module refactor, enemy AI ships, directional shields, torpedoes / missiles / point defense, wave combat loop
3. ✅ Active modules (Q/E/R/F), all five playable classes, class picker
4. ✅ Open world: cruise drive, jump gates, four sectors, dynamic encounters, docking, saves
5. ✅ Stations: drydock (repair, hulls, loadouts), AI wingmen, 7-mission campaign
