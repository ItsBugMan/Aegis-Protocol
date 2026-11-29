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
`tacticalCruiser`, `aegisCorvette`, `aegisFrigate`, `heavyCruiser`, `battlecruiser`, `carrier`) to preselect a class, `?mode=survival` to preselect Wave Survival.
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
| Auto-fire at locked target | AUTO | U |
| Cycle target lock | LOCK | Tab |
| Tactical zoom | ZOOM | Z |
| Route power | WEP / SHD / ENG / BAL | 1 / 2 / 3 / 4 |
| Pitch follows aim | PITCH button | T |
| Debug readout | DBG | F3 or P |

Route to a subsystem, then route to it again to push it to 100% and **overcharge** it:
WEP = piercing railgun, SHD = damage-absorbing barrier, ENG = emergency burn.

## Graphics

Rendering is fully procedural (no downloaded art). The graphics are:

- HDR bloom, real-time sun shadows, MSAA, sun lens flare, vignette and film grain.
- PBR hull materials generated at load time: albedo, normal, roughness/metal and lit-window maps.
- Bevelled armour plates, dense surface detail and detailed turrets and engine bells.
- Effects: smoke, spark streaks, shockwaves, tumbling debris and dynamic explosion lighting.
- Texture resolution scales with the quality preset. Hull maps are 1K / 2K / 2K / 4K.
- Planets in orbit:
  - Up to 2K surface maps, with crater and continent relief from normal maps.
  - Cloud decks that drift.
  - A scattering atmosphere: a day-side limb glow, an orange band at the terminator, and a halo when lit from behind.
  - City lights on the night side of colonized worlds.
- Planet surfaces:
  - Four tileable ground materials per world (for example grass, sand, cliff rock and snow).
  - Ground textures are generated in a Web Worker as you approach a planet.
  - Rendering blends two texture scales to hide repetition, projects cliffs from three axes so they don't stretch, adds detail normal maps, and draws rippling water and flowing lava.
- Planet atmospheres:
  - A scattering sky with sun glare and a procedural cloud deck.
  - Haze that builds with distance and altitude, picking up sunlight when you look toward the sun.
  - Cloud banks you can fly through, and cloud shadows that sweep across the ground.
- Weather, rolled per landing:
  - Clear, cloudy, overcast and rain.
  - Thunderstorms with lightning strikes and thunder shake.
  - Snowfall and blizzards.
  - Haze and dust storms.
  - Volcanic ashfall with embers.

Pick **GRAPHICS: LOW / MED / HIGH / ULTRA** on the start screen (the page reloads), or add `?gfx=low` to the URL.
LOW turns off bloom, shadows and dynamic lights for older phones.

## Weapons

| Weapon | Type |
|---|---|
| Plasma Cannon / Burst Plasma | Energy bolts |
| Pulse Laser | Fast bright laser streaks |
| Beam Laser | Continuous hitscan beam (damage and heat per second) |
| Plasma Blaster | Slow heavy plasma orbs with splash damage |
| Autocannons | Kinetic tracers |
| Kinetic Railgun | Hypervelocity slugs with trails |
| Broadside batteries, missiles, heavy torpedoes, point defense, overcharge railgun | |

Alternate primaries are bought and mounted at the drydock. **AUTO** (U) fires every weapon that can reach your
locked target. Ships, shots and missiles collide with asteroids and structures; jump gates stay open in the middle.

## Classes & modules

| Class | Role | Q | E | R | F |
|---|---|---|---|---|---|
| Dreadnought | Ultra-heavy brawler | Emergency Repair | Shield Bulwark | Broadside Overdrive | Flak Screen |
| Destroyer | Fast aggressor | Afterburner | Missile Swarm | Flak Screen | Emergency Repair |
| Artillery Cruiser | Long-range glass cannon | Siege Mode (toggle) | Scan Pulse | Emergency Warp | Emergency Repair |
| Tactical Cruiser | Support / electronic warfare | Repair Beam | Shield Drain Tether | Sensor Disruption | Shield Recharge |
| Corvette | Recon / flanker | Cloaking Field | Afterburner | Torpedo Run | Emergency Warp |
| Frigate | Cheap fast escort | Afterburner | Flak Screen | Scan Pulse | Emergency Repair |
| Heavy Cruiser | Turreted line ship with broadsides | Shield Bulwark | Broadside Overdrive | Flak Screen | Emergency Repair |
| Battlecruiser | Fast capital, torpedo striker | Afterburner | Torpedo Run | Shield Bulwark | Emergency Repair |
| Carrier | Fighter squadrons and fleet support | Launch Fighters | Repair Beam | Flak Screen | Shield Recharge |

New hulls are bought in the drydock hangar and can be hired as wingmen. **Launch Fighters** puts a
4-fighter squadron in the air (up to 8). The fighters attack your locked target or the nearest threat
and circle the carrier when there is nothing to shoot.

### Other ships

- **Fighters, pirate raiders.** NPC-only hulls. Pirates now field their own raider hull.
- **Faction fleets.** These scale with a power's strength. Strong powers bring heavy cruisers,
  battlecruisers and carriers that launch their own fighters.
- **Ambient traffic.** Civilian haulers run between gates and stations, mining barges work the
  asteroid belts, and the system owner's patrols sweep between landmarks using the cruise drive.
  Traffic is capped at a few ships to stay light on phones.

Modules are data in `js/config/modules.js` and drive a shared status-effect system
(speed, damage dealt/taken, cloak, anchor, marked, jammed, repair over time).

## The galaxy

Open World spans **505 real star systems** within about 80 light-years of Sol, built from the HYG star catalogue
and the Open Exoplanet Catalogue (see `DATA_LICENSES.md`). Each system's star colour follows its real spectral type
and its planets are its confirmed exoplanets (or marked *uncharted*). Jump lanes connect each system to its real
nearest neighbours, and every gate points toward the star it leads to. The four campaign sectors are pinned to real
stars: Kepler's Reach (Tau Ceti), Halcyon Yards (Epsilon Eridani), Cinder Belt (Barnard's Star) and Tempest Deep
(Gliese 876).

**Powers**: eleven fictional factions hold territory on the real map. They are the Terran Union, the Aegis
Protectorate, the Centauri Compact, the Sirius Hegemony, the Procyon Syndicate, the Altair Dominion, the Vega
Concord, the Cygnus Free Worlds and the Fomalhaut Freeholds, plus the Red Talon and Wolf Raiders pirates.
A background simulation advances one galactic day about every 25 s of play:

- Relations drift with ideology, borders, trade and shared enemies.
- Powers declare war, sign ceasefires, treaties, alliances and trade agreements, and colonize unclaimed stars.
- Wars open fronts on border systems that flip ownership.
- If a front is in your system, it is fought live and the result is real.

Everything shows up in the galactic news (MAP → POWERS).

**Your career**: you start as an Aegis ensign. At any station's FACTION tab you can resign, or join another
power once you have enough reputation; its enemies become yours, and you earn rank, salary and cheaper repairs.
Or go freelance and take mercenary **contracts** (hunt, defend, assault) from any power that isn't hostile to
you. Taking work against a power makes it hostile until the job is done. Plot multi-jump routes on MAP → GALAXY.

Regenerate the star data with `python3 tools/build_galaxy.py hygdata_v41.csv open_exoplanet_catalogue.txt > js/config/galaxy/stars.js`.

## True-scale star systems

Every system is built at real scale:

- **The star** sits at the centre with its true radius.
- **Planets** orbit at real distances with real radii. Sol uses catalogue values: Earth at 1 AU with a 6,371 km
  radius, Jupiter at 5.2 AU with 69,911 km. Other systems get plausible values from the star's luminosity and
  the planet's type.
- **The inhabited hub** orbits the main world. Stations, asteroid belts, battles and missions are grouped
  around it.
- **Jump gates** sit out beyond the outermost planet, in the direction of the system they lead to.

**Supercruise** handles the distances. Speed builds exponentially and is capped by your distance to the
nearest star, planet, station or gate, and by the distance left to your destination. It reaches hundreds
of times light speed in open space, then slows on its own as you arrive. Crossing to a gas giant 0.9 AU
away takes about half a minute; a gate several AU out, under a minute.

Under the hood:

- The star and planets draw in a separate pass with their own depth range. Very distant ones are drawn as
  scaled-down stand-ins that look the same size from where you are.
- A floating origin keeps everything precise. In space it shifts the world under you as you move; on a
  planet it rotates the world about the planet's centre.
- The HUD switches between m, km and AU, and between m/s, km/s and multiples of light speed (c). The
  system map uses a log scale so the hub, planets and gates all fit on one screen.

## Planets

Rocky, Earth-like, lava and small ice worlds can be fought over; gas giants and large ice giants cannot.
Fly close to one and press **DESCEND** (H) to drop through the atmosphere onto a procedurally generated
surface. Planets are mapped at **true scale**:

- **Real size.** Earth is a full 6,371 km-radius globe and Mars is 3,390 km. Other worlds take catalogue
  values or estimates from their mass and type.
- **No edges.** The surface is one continuous sphere with real curvature and true horizons, and you can fly
  all the way around it.
- **Detail around you.** Terrain is drawn as GPU clipmap rings: concentric rings of mesh that stay detailed
  near you and coarsen out to the horizon. Heights come from the same seeded function the game uses for
  collisions.
- **Floating origin.** As you travel, the world quietly re-centres under you by rotating about the planet's
  centre, so precision holds anywhere on the globe.

The surface type depends on the world:

- **Earth-like:** oceans, beaches, forests and snowcaps.
- **Dusty:** orange skies and canyons.
- **Rocky:** cratered highlands.
- **Lava:** glowing lava seas.
- **Ice:** frozen sheets.
- **Airless:** starlit, open to space.

Terrain and buildings are solid for ships and for shots, and AI pilots climb to avoid them.
Each landing also gets its own weather (see Graphics).

Who settles a world depends on who owns the system. Capitals and Earth-like worlds are almost always
colonized. Settled planets show city lights on their night side from orbit, and are marked ◉ on the
sector map (▾ marks a planet you can land on but nobody lives on). A colony has:

- a planned future city:
  - an arcology spire at the centre, ringed by glowing boulevards and radial avenues
  - districts stepping down from megatowers (setback towers, rotundas, twin towers joined by skybridges)
    to roof-garden hab blocks
  - an elevated maglev loop with trains, flying traffic lanes and rooftop pads
  - geodesic domes over the districts on worlds you can't breathe on
- a spaceport you can dock at
- defense batteries and missile sites ringing the city

What happens when you land:

| Situation | What happens |
|---|---|
| Colony hostile to you | **Strike**: batteries and garrison open fire. Destroy every emplacement for a payout; the owner loses strength. |
| Friendly or neutral colony | **Defend**: raiders hostile to you both may attack while you're there. Beat them for credits and reputation. |
| Uncolonized world | Sometimes a pirate outpost is dug in; otherwise it's quiet. |

Station boards offer **Strike** contracts against enemy colonies. Climb high and press **RETURN TO ORBIT**
to leave.

### Entry and ascent

Descending is flown in real time on a realistic corridor. It runs from the entry interface at about 120 km
down to about 11 km, covering the full real downrange of more than 1,400 km on Earth. Entries last about 6–7 minutes; Mars-like worlds take longest.

1. **High-altitude glide.** Orbital speed bleeds off slowly.
2. **Peak heating, 70–45 km.** A plasma sheath and a luminous wake form around the hull, hot debris sheds
   off, the screen shimmers with heat, and comms black out.
3. **Transonic slowdown.** Heavy buffeting ends in a sonic boom.
4. **Cloud break.** You drop below the cloud deck and take control.

Along the way:

- The sky goes from black space with a thin glowing limb over the curved horizon to full daylight as you
  descend. Stars fade out as you descend.
- A telemetry panel shows the phase, altitude, speed and Mach, hull temperature, g-load and time remaining.
- Steer left and right to shift the landing zone.
- **[H] toggles 4× time warp.**

Airless worlds use a powered descent with the engines firing retrograde instead of a plasma sheath.
Returning to orbit is a 5-minute powered ascent: a climb, a gravity turn and orbital insertion.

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
js/core/              utils, procedural PBR assets, quality presets, render pipeline (bloom/post), VFX, input, camera, pools
js/ship/              ship entity, procedural ship factory, physics, power, shields, weapons
js/ai/                AI controller (drives ships through the same command interface as the player)
js/combat/            combat manager (hits, collisions, deaths), missiles, wave director, wingmen
js/campaign/          mission tracker (objectives, scripted assaults, gate routing)
js/galaxy/            star systems & lanes, sector generation, politics simulation, contracts, live battles
tools/                build_galaxy.py (catalogue → star data)
js/world/             sector loader, planets, stations & jump gates, collision world, encounter director, ambient traffic,
                      planet surfaces (terrain, colonies, ground missions)
js/ui/                HUD, sector map, drydock
```

## Milestones

1. ✅ Flight model, power routing, gunnery, touch + desktop controls
2. ✅ Module refactor, enemy AI ships, directional shields, torpedoes / missiles / point defense, wave combat loop
3. ✅ Active modules (Q/E/R/F), all five playable classes, class picker
4. ✅ Open world: cruise drive, jump gates, four sectors, dynamic encounters, docking, saves
5. ✅ Stations: drydock (repair, hulls, loadouts), AI wingmen, 7-mission campaign
7. ✅ Living galaxy: 505 real star systems, 11 powers with diplomacy and wars, live battles, factions & mercenary contracts
6. ✅ Visual overhaul: PBR materials, bloom, shadows, detailed models, new weapons and effects, environment collisions, auto-fire, quality presets
9. ✅ Planetary combat: landable worlds, procedural terrain, colonies with defenses, strike/defend missions
8. ✅ More ships: frigate, heavy cruiser, battlecruiser, carrier (with fighter squadrons), raider, hauler, mining barge; ambient traffic and patrols
