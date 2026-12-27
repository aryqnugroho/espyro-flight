# ESPYRO Flight: contract for coding agents

- Reply to the owner in Indonesian. UI copy is Indonesian with English aviation terms; code comments and this file are English. No em dashes.
- `D:\ESPYRO-BASE` is read-only source material. Its `DESIGN.md` decides colours, type and shapes; `src/style.css` holds the tokens used here. Its `motionGraph/lela-3d` and `lela-2026.stl` feed `scripts/bake-aircraft.mjs`.
- Stack: Three.js, TypeScript, Vite. No React, no physics engine, no server, no request to another host.
- Owner's decisions: launch from the bungee launcher and land on the belly (no wheels); ailerons and ruddervators only (no flaps); gimbal tilts 0 to -90 degrees and is stabilised; orange or red target = drop, blue = report; assisted flight is the default; nothing is published yet.
- Stages: 0 hangar, 1 flight, 2 island, 3 missions (MVP), 4 extras. Stop after each stage so the owner can judge it.

## Conventions

- Aircraft files use airframe coordinates: mm, nose at x = 0, y up, left wing on +z. The livery is projected from these, so moving parts keep them and turn around `userData.hinge`. The game world is in metres, nose toward -z.
- Surface angles are in radians; positive lifts the trailing edge.
- `src/flight/` stays free of Three.js, so it can be tested without a browser.
- Export only the outer skin of the aircraft: a published game can be downloaded by anyone.

## Before a commit

Run `pnpm build`, `pnpm test` and `pnpm test:page`, and look at the pictures in `tests/out/`. One local commit per finished task, with Why, Changed, Verified and Open. Never push or add a remote unless the owner asks.
