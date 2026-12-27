# ESPYRO Flight: contract for coding agents

- Reply to the owner in Indonesian. Names of features, buttons, titles and data labels on the screen are English aviation terms, sentences that explain are Indonesian (owner, 2026-12-27); code comments and this file are English. No em dashes.
- `D:\ESPYRO-BASE` is read-only source material. From its `DESIGN.md` only the identity counts here: colours, fonts, logo and the four-pointed star. Its white panels, bento and ban on glass belong to the web app of the team, not to this game; `src/style.css` holds the tokens used here. Its `motionGraph/lela-3d` and `lela-2026.stl` feed `scripts/bake-aircraft.mjs`.
- Stack: Three.js, TypeScript, Vite. No React, no physics engine, no server, no request to another host.
- Owner's decisions: launch from the bungee launcher and land on the belly (no wheels); ailerons and ruddervators only (no flaps); gimbal tilts 0 to -90 degrees and is stabilised; orange or red target = drop, blue = report; assisted flight is the default; nothing is published yet. The map is the team's practice field near Raci, Pasuruan, with the pit under the trees and the launcher beside the strip; it replaced the fictional island.
- Stages: 0 hangar, 1 flight, 2 island, 3 missions (MVP), 4 extra missions, saved progress, light, 5 transparent screens, original logos, English terms and the start screen on the hangar wall, 6 AUTO mode and the ground station on the laptop in the pit. Stop after each stage so the owner can judge it. Stages 0 to 6 are done.

## Theme lock

The owner has judged and accepted the present look (2026-12-27) and does not want it redone. Add to it, never restyle it. The full rules are in section 2 of `PRD.md`; they stay in force after stage 6.

- A task about one feature is no permission to change another screen. Ask the owner first, with a picture before and after, if you want to change: the tokens in `src/style.css`, the two fonts, `public/brand/`, the start screen on the hangar wall, the hangar screen, the mission dock, the compass and readouts, or the sweep between places.
- Design skills, plugins and general style guides may check contrast, focus and touch size. Their advice to change palette, type, shapes or layout does not apply here.
- Style a new screen in its own block of `src/game/game.css`, under the id of that screen, and reuse what exists (`.big`, `.primary`, `.pair`, `.sheet`, `kbd`). No new colours, no third font, no white panels except behind the logo.
- Before you touch the interface, keep a copy of the pictures in `tests/out/` (they are not in git) and compare them afterwards: screens you were not asked to change must look the same.
- Screens use one material: navy glass (`--glass`, and `--glass-dense` for dialogs) with white text, `--dim` for second text. No `backdrop-filter`: the frame has no time left for it. Text must keep 4.5:1 in front of a cloud. Yellow is for the goal, the active mode and the next step only. New controls and messages go on glass; only the readouts at the top (compass, AS, ALT, THR, LINK) stand on the bare picture, white with a dark edge, like in an aircraft game (owner, 2026-12-27).
- The large type (Sora 800, capitals) and slanted bars belong to places and choices: start, hangar, mission tabs. Panels with values and the flight itself stay plain.
- The logos in `public/brand/` are the originals of the team, only cropped and made smaller: `logo-full.png` on a compact white tile in the hub rail header and while loading, `typograph.png` on the banner and the front of the hangar. Never recolour them or set type next to them.

## Conventions

- Aircraft files use airframe coordinates: mm, nose at x = 0, y up, left wing on +z. The livery is projected from these, so moving parts keep them and turn around `userData.hinge`. The game world is in metres, nose toward -z.
- Surface angles are in radians; positive lifts the trailing edge.
- `src/flight/` and `src/world/terrain.ts` never draw: from Three.js they use only its math classes, so they run in tests without a browser.
- `public/map/` comes from `scripts/bake-map.py` and open data only. Never copy Google Maps pictures into it, and keep the credits under the map in the mission dock, and put them on every new screen with a map. The field lies on an air force base: add nothing about the base itself.
- `src/world/`: `world.ts` ground, sea and sky; `plants.ts` trees and grass; `built.ts` houses and roads; `airfield.ts` strip and pit; `hangar.ts` the hangar beside the tent; `shading.ts` what they share; `atmosphere.ts` the scattered light of sky, haze and sun; `rays.ts` the rays around the sun, drawn over the finished picture. Leaves, plots and clouds are painted while the game loads, so they cost no download.
- `atmosphere.ts` replaces the fog chunks of three.js for every material: `scene.fog` only switches the haze on and its density carries the mist at the edge (0 to 1). Ambient light comes from `scene.environment` alone; this version of three.js uses it for Lambert materials too, so add no hemisphere light. `LightProbe` no longer exists. After an update of three.js, look at the haze and at the shaded sides first.
- `built.ts` draws rooms behind windows and open doors in the wall shader (interior mapping).
- `src/flight/wind.ts`, `link.ts` and `auto.ts` hold the edge of the map, the radio signal, the return to launch and the pure autopilot (`Autopilot`, `buildSurveyGrid`, `validatePlan`, `parseAutoPlan`). The team launches to the north and lands from the south.
- `src/missions/`: `missions.ts` holds the plans, the base class `Mission` and the deliveries, `trials.ts` the gates, survey, search and glide (both pure), `targets.ts` draws tarps and stars, `scenery.ts` gates, survey cells, the lost aircraft and the ghost, `sortie.ts` joins them with the payload bay and the falling package. `src/flight/drop.ts` is the fall itself; the mark in the gimbal picture runs the same steps, so change both by changing `Fall`.
- A new mission is a plan in `PLANS`, a class with `track` or `report`, and a case in `start()`. `src/game/progress.ts` keeps its stars and best value and checks what it reads back. Star times were tuned with the simulated pilots in `tests/trials.test.ts`; run them after changing a course or the flight model.
- Assisted flight is called FBWA on the screen. With the stick centred it also holds the height, which is closer to FBWB of ArduPilot.
- Mission `id`s stay Indonesian (`dekat`, `gerbang`), because saved stars hang on them. The missions are one low dock, so the aircraft stays in view.
- The game opens directly on `#menu` (Flight Deck Split Rail: `#dock` on the left with compact header, scrollable mission list + map/briefing, and pinned `Launcher Start`/`Air Start` footer; `.places` with Hangar, Ground Station, and Settings on top-right; full launcher view on the right). The old hangar wall start screen (`#title` / `title.ts`) and hangar side-wall logo were removed at the owner's request (2026-12-27). Missions, hangar, and Ground Station are places: `sweep()` in `src/game/game.ts` covers the screen, `settle()` moves everything behind it. No camera walks between them.
- `src/game/compass.ts` is a bare tape in the style of War Thunder, with degrees every 30 and the figure above it, that shows where the goal and the strip lie, `src/game/plan-map.ts` holds shared map projection and drawing helpers for the flight plan and Ground Station, and `src/game/gcs.ts` implements the Ground Station Plan and Fly Data tabs (with a live scissor-rendered camera on Fly Data and zero 3D render on Plan). Names of keys in hints stand in [brackets] and are drawn as keys.
- While nobody flies, `ashore()` in `game.ts` moves the camera and shifts the picture so that no panel covers the aircraft. Under the hangar roof the building throws a real shadow and `world.shine(true)` gives neutral light from below; both must be off in flight.
- `src/audio/sound.ts` makes every sound with Web Audio: no samples, no songs. Effects and music are switched off separately.
- `src/world/terrain.ts` is the only source of ground height. Drawing and touching the ground both read it.
- The flight runs in fixed steps of 1/120 s. `index.html` is the only page. `src/game/hangar.ts` puts the aircraft on its stand in the hangar and uses the same `Input` as the flight.
- Budget per frame, shadow pass included: 120 draw calls and 9 ms at 1920x1080 on the owner's MX230. The map takes up to 500,000 triangles on a laptop and 280,000 on a phone, more than planned, and is at the limit of draw calls; measure before adding scenery, and merge or instance it. Measured after the hangar moved in: 6 to 10 ms, and about 11 ms facing the sun, where the rays cost 1.5 ms. The time budget is therefore used up.
- Export only the outer skin of the aircraft: a published game can be downloaded by anyone.

## Before a commit

Run `pnpm build`, `pnpm test` and `pnpm test:page`, and look at the pictures in `tests/out/`. One local commit per finished task, with Why, Changed, Verified and Open. Never push or add a remote unless the owner asks.
