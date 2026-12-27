# ESPYRO Flight: contract for coding agents

- Reply to the owner in Indonesian. UI copy is Indonesian with English aviation terms; code comments and this file are English. No em dashes.
- `D:\ESPYRO-BASE` is read-only source material. Its `DESIGN.md` decides colours, type and shapes; `src/style.css` holds the tokens used here. Its `motionGraph/lela-3d` and `lela-2026.stl` feed `scripts/bake-aircraft.mjs`.
- Stack: Three.js, TypeScript, Vite. No React, no physics engine, no server, no request to another host.
- Owner's decisions: launch from the bungee launcher and land on the belly (no wheels); ailerons and ruddervators only (no flaps); gimbal tilts 0 to -90 degrees and is stabilised; orange or red target = drop, blue = report; assisted flight is the default; nothing is published yet. The map is the team's practice field near Raci, Pasuruan, with the pit under the trees and the launcher beside the strip; it replaced the fictional island.
- Stages: 0 hangar, 1 flight, 2 island, 3 missions (MVP), 4 extras. Stop after each stage so the owner can judge it.

## Conventions

- Aircraft files use airframe coordinates: mm, nose at x = 0, y up, left wing on +z. The livery is projected from these, so moving parts keep them and turn around `userData.hinge`. The game world is in metres, nose toward -z.
- Surface angles are in radians; positive lifts the trailing edge.
- `src/flight/` and `src/world/terrain.ts` never draw: from Three.js they use only its math classes, so they run in tests without a browser.
- `public/map/` comes from `scripts/bake-map.py` and open data only. Never copy Google Maps pictures into it, and keep the credits in the start menu. The field lies on an air force base: add nothing about the base itself.
- `src/world/`: `world.ts` ground, sea and sky; `plants.ts` trees and grass; `built.ts` houses and roads; `airfield.ts` strip and pit; `shading.ts` what they share. Leaves, plots and clouds are painted while the game loads, so they cost no download.
- `src/flight/wind.ts` and `link.ts` hold the edge of the map, the radio signal and the return to launch. The team launches to the north and lands from the south.
- `src/missions/`: `missions.ts` holds the points and the rules (pure), `targets.ts` draws tarps and stars, `sortie.ts` joins them with the payload bay and the falling package. `src/flight/drop.ts` is the fall itself; the mark in the gimbal picture runs the same steps, so change both by changing `Fall`.
- Assisted flight is called FBWA on the screen. With the stick centred it also holds the height, which is closer to FBWB of ArduPilot.
- `src/audio/sound.ts` makes every sound with Web Audio: no samples, no songs. Effects and music are switched off separately.
- `src/world/terrain.ts` is the only source of ground height. Drawing and touching the ground both read it.
- The flight runs in fixed steps of 1/120 s. `index.html` is the game, `hangar.html` the aircraft on its stand.
- Budget per frame, shadow pass included: 120 draw calls and 9 ms at 1920x1080 on the owner's MX230. The map takes up to 500,000 triangles on a laptop and 280,000 on a phone, more than planned, and is at the limit of draw calls; measure before adding scenery, and merge or instance it.
- Export only the outer skin of the aircraft: a published game can be downloaded by anyone.

## Before a commit

Run `pnpm build`, `pnpm test` and `pnpm test:page`, and look at the pictures in `tests/out/`. One local commit per finished task, with Why, Changed, Verified and Open. Never push or add a remote unless the owner asks.
