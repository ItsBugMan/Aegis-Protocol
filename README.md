# Aegis Protocol

A single-player tactical capital-ship combat game in Three.js: slow, heavy warships,
directional shields, real-time power routing and broadsides. Zero build step:
plain HTML/CSS/ES modules, with Three.js loaded from a CDN through an import map.

## Play

ES modules don't load from `file://`, so serve the folder over HTTP:

- **GitHub Pages**: Settings → Pages → deploy from `main`, root. Then open `https://<user>.github.io/aegis-protocol/`.
- **Mobile editors**: use Acode's or Spck's built-in preview server.
- **Desktop**: `python3 -m http.server` in this folder, then open `http://localhost:8000`.

Add `?god` to the URL for an invulnerable test ship, and `?ship=artilleryCruiser` (or `dreadnought`, `aegisDestroyer`,
`tacticalCruiser`, `aegisCorvette`) to preselect a class.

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

## Layout

```
index.html            HUD markup, import map, on-screen error reporter
css/hud.css
js/main.js            boot, game loop, player wiring, targeting
js/config/            game tuning, ship blueprints, weapons, factions, modules & effects
js/core/              utils, shared assets, input, camera rig, particle/bolt pools
js/ship/              ship entity, procedural ship factory, physics, power, shields, weapons
js/ai/                AI controller (drives ships through the same command interface as the player)
js/combat/            combat manager (hits, collisions, deaths), missiles, wave director
js/world/             sector: sky, sun, gas giant, asteroids, shipyard, space dust
js/ui/                HUD
```

## Milestones

1. ✅ Flight model, power routing, gunnery, touch + desktop controls
2. ✅ Module refactor, enemy AI ships, directional shields, torpedoes / missiles / point defense, wave combat loop
3. ✅ Active modules (Q/E/R/F), all five playable classes, class picker
4. Open world: cruise drive, jump gates, sectors, dynamic encounters
5. Stations: drydock, loadouts, AI wingmen, campaign
