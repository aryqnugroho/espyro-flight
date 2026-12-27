# ESPYRO Flight: contract for coding agents

- Reply to the owner in Indonesian. Names of features, buttons, titles and data labels on the screen are English aviation terms, sentences that explain are Indonesian (owner, 2026-12-27); code comments and this file are English. No em dashes.
- `D:\ESPYRO-BASE` is read-only source material. Its `DESIGN.md` decides colours, type and shapes, except that panels here are transparent (owner, 2026-12-27); `src/style.css` holds the tokens used here. Its `motionGraph/lela-3d` and `lela-2026.stl` feed `scripts/bake-aircraft.mjs`.
- Stack: Three.js, TypeScript, Vite. No React, no physics engine, no server, no request to another host.
- Owner's decisions: launch from the bungee launcher and land on the belly (no wheels); ailerons and ruddervators only (no flaps); gimbal tilts 0 to -90 degrees and is stabilised; orange or red target = drop, blue = report; assisted flight is the default; nothing is published yet. The map is the team's practice field near Raci, Pasuruan, with the pit under the trees and the launcher beside the strip; it replaced the fictional island.
- Stages: 0 hangar, 1 flight, 2 island, 3 missions (MVP), 4 extra missions, saved progress, light, 5 transparent screens, original logos, English terms and the start screen on the hangar wall, 6 AUTO mode and the ground station on the laptop in the pit. Stop after each stage so the owner can judge it.

## Conventions

- Aircraft files use airframe coordinates: mm, nose at x = 0, y up, left wing on +z. The livery is projected from these, so moving parts keep them and turn around `userData.hinge`. The game world is in metres, nose toward -z.
- Surface angles are in radians; positive lifts the trailing edge.
- `src/flight/` and `src/world/terrain.ts` never draw: from Three.js they use only its math classes, so they run in tests without a browser.
- `public/map/` comes from `scripts/bake-map.py` and open data only. Never copy Google Maps pictures into it, and keep the credits under the map in the start menu. The field lies on an air force base: add nothing about the base itself.
- `src/world/`: `world.ts` ground, sea and sky; `plants.ts` trees and grass; `built.ts` houses and roads; `airfield.ts` strip and pit; `hangar.ts` the hangar beside the tent; `shading.ts` what they share; `atmosphere.ts` the scattered light of sky, haze and sun; `rays.ts` the rays around the sun, drawn over the finished picture. Leaves, plots and clouds are painted while the game loads, so they cost no download.
- `atmosphere.ts` replaces the fog chunks of three.js for every material: `scene.fog` only switches the haze on and its density carries the mist at the edge (0 to 1). Ambient light comes from `scene.environment` alone; this version of three.js uses it for Lambert materials too, so add no hemisphere light. `LightProbe` no longer exists. After an update of three.js, look at the haze and at the shaded sides first.
- `built.ts` draws rooms behind windows and open doors in the wall shader (interior mapping).
- `src/flight/wind.ts` and `link.ts` hold the edge of the map, the radio signal and the return to launch. The team launches to the north and lands from the south.
- `src/missions/`: `missions.ts` holds the plans, the base class `Mission` and the deliveries, `trials.ts` the gates, survey, search and glide (both pure), `targets.ts` draws tarps and stars, `scenery.ts` gates, survey cells, the lost aircraft and the ghost, `sortie.ts` joins them with the payload bay and the falling package. `src/flight/drop.ts` is the fall itself; the mark in the gimbal picture runs the same steps, so change both by changing `Fall`.
- A new mission is a plan in `PLANS`, a class with `track` or `report`, and a case in `start()`. `src/game/progress.ts` keeps its stars and best value and checks what it reads back. Star times were tuned with the simulated pilots in `tests/trials.test.ts`; run them after changing a course or the flight model.
- Assisted flight is called FBWA on the screen. With the stick centred it also holds the height, which is closer to FBWB of ArduPilot.
- Screens use one material: navy glass (`--glass`, and `--glass-dense` for dialogs) with white text, `--dim` for second text. No `backdrop-filter`: the frame has no time left for it. Text must keep 4.5:1 in front of a cloud. Yellow is for the goal, the active mode and the next step only. New controls and messages go on glass; only the readouts at the top (compass, AS, ALT, THR, LINK) stand on the bare picture, white with a dark edge, like in an aircraft game (owner, 2026-12-27).
- The logos in `public/brand/` are the originals of the team, only cropped and made smaller: `logo-full.png` on white in the menu, while loading and on the outer wall of the hangar, `typograph.png` on the banner and the front of the hangar. Never recolour them or set type next to them.
- Mission `id`s stay Indonesian (`dekat`, `gerbang`), because saved stars hang on them. The missions are one low dock, so the aircraft stays in view.
- `src/game/title.ts` is the start screen: real buttons, laid on the wall of the hangar with a `matrix3d` that follows the camera (`LETTERED` in `hangar.ts` is their corner). `WIDE` and `TALL` hold its camera and aircraft. Title, missions and hangar are places: `sweep()` in `game.ts` covers the screen, `settle()` moves everything behind it. No camera walks between them.
- The large type (Sora 800, capitals) and slanted bars belong to places and choices: start, hangar, mission tabs. Panels with values and the flight itself stay plain.
- `src/game/compass.ts` is a bare tape in the style of War Thunder, with degrees every 30 and the figure above it, that shows where the goal and the strip lie, `src/game/plan-map.ts` draws the flight plan from the ground picture that is already loaded. Names of keys in hints stand in [brackets] and are drawn as keys.
- While nobody flies, `ashore()` in `game.ts` moves the camera and shifts the picture so that no panel covers the aircraft. Under the hangar roof the building throws a real shadow and `world.shine(true)` gives neutral light from below; both must be off in flight.
- `src/audio/sound.ts` makes every sound with Web Audio: no samples, no songs. Effects and music are switched off separately.
- `src/world/terrain.ts` is the only source of ground height. Drawing and touching the ground both read it.
- The flight runs in fixed steps of 1/120 s. `index.html` is the only page. `src/game/hangar.ts` puts the aircraft on its stand in the hangar and uses the same `Input` as the flight.
- Budget per frame, shadow pass included: 120 draw calls and 9 ms at 1920x1080 on the owner's MX230. The map takes up to 500,000 triangles on a laptop and 280,000 on a phone, more than planned, and is at the limit of draw calls; measure before adding scenery, and merge or instance it. Measured after the hangar moved in: 6 to 10 ms, and about 11 ms facing the sun, where the rays cost 1.5 ms. The time budget is therefore used up.
- Export only the outer skin of the aircraft: a published game can be downloaded by anyone.

## Before a commit

Run `pnpm build`, `pnpm test` and `pnpm test:page`, and look at the pictures in `tests/out/`. One local commit per finished task, with Why, Changed, Verified and Open. Never push or add a remote unless the owner asks.
