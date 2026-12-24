# 🌄 Aurelia Wilds — a complete open-world adventure

[![make.fun · best-open-world-game-20261224-0000](https://make.fun/badge/best-open-world-game-20261224-0000.svg)](https://make.fun/bounty/best-open-world-game-20261224-0000?utm_source=github&utm_medium=readme&utm_campaign=best-open-world-game-20261224-0000)
[![rank](https://make.fun/badge/best-open-world-game-20261224-0000/daystoreotc2/best-open-world-20261224/rank.svg)](https://make.fun/bounty/best-open-world-game-20261224-0000?utm_source=github&utm_medium=readme&utm_campaign=best-open-world-game-20261224-0000)
[![reward](https://make.fun/badge/best-open-world-game-20261224-0000/daystoreotc2/best-open-world-20261224/reward.svg)](https://make.fun/bounty/best-open-world-game-20261224-0000?utm_source=github&utm_medium=readme&utm_campaign=best-open-world-game-20261224-0000)

The three shrines have gone dark. **Aurelia Wilds** is a complete
open-world adventure in two files with zero assets: a seeded
3200×2400 world of seven biomes, a nine-house village with five
wandering, talking villagers, wildlife with real AI, a wolf pack that
hunts the highland road at dusk, a full day/night cycle with rain and
fireflies, sword combat, sun-shard collectibles, a six-quest story, a
live minimap — and a bot hero who can finish the whole tale while you
watch. Every tree, house, creature, shrine flame and letter is
generated procedurally; nothing is downloaded, nothing is an image.

**Play:** open `game/index.html` in any browser (or
`node main.ts --serve`). No build step, no libraries, no network — it
runs fully offline, on keyboard or touch (floating joystick + buttons).

## The world

Two value-noise fields (elevation, moisture) decide every one of the
4,800 tiles, bent around the story landmarks so the geography always
holds while the wilds between reshuffle per seed: a lake basin with
reed shallows in the south-west, pinewood and flower meadows through
the middle, the Sunscar Desert with cacti and ruins in the south-east,
highlands rising to a snow summit in the north-east, and the village
on its green shore. Dirt paths are carved village→shrines→summit, so
the map reads like a place people actually travel. ~1,300 decor
objects (pines, oaks, rocks, cacti, dunes, flowers, reeds, ruins) are
scattered by biome and y-sorted with everything that moves.

## The quest chain

1. **Speak with Elder Mira** by the village well. Tomas, Pip, Sana and
   Old Bram each have their own lines and hints, too.
2. **Gather 5 moonherb** from the west meadows.
3. **Light the three shrines** — Ember, Tide and Gale braziers at the
   ends of the carved paths.
4. **Drive off the wolf pack** — five wolves den on the highland road;
   they circle-strafe, lunge, show their HP, and bite harder after
   dusk. The quest wants three driven off.
5. **Collect 8 of Pip's 12 sun shards**, hidden across every biome.
6. **Climb to the summit altar** for the Dawn of Aurelia: a 1–3 star
   verdict over time, shards, coins, wolves, biomes discovered and
   falls. Press `R` for a fresh seed.

## Alive while you wander

- **Creature AI:** rabbits bolt, deer startle and bound, foxes slip
  sideways, wolves hunt with aggro ranges that grow at night; everyone
  grazes and wanders around a home point when left alone.
- **Day and weather:** dawn gold, noon clarity, dusk ember, indigo
  nights with fireflies and lit village windows; rain sweeps in and
  out; the HUD clock and minimap never stop.
- **Hero kit:** hearts + HP, stamina sprint, an arcing sword swing
  with knockback, hurt flash and screen shake, resting by the well to
  heal, coins and hearts to find, biome-discovery toasts, an objective
  arrow with distance, and a quest tracker.
- **Bot hero (`B`):** A* pathfinding over the tile grid with
  unstuck sidesteps; it talks, gathers, lights, fights and climbs the
  entire story — the same bot the tests use to prove the game is
  finishable on multiple seeds.
- **Sound:** tiny procedural WebAudio chimes for quests and shards
  (`M` mutes); never a gate, always a garnish.

## Controls

| Input | Action |
|---|---|
| WASD / arrows / joystick | explore |
| Shift / RUN | sprint (stamina) |
| Space / J / SWORD | sword swing |
| E / F / TALK | talk, light shrine, wake altar |
| B | bot hero on/off |
| P | pause |
| M | sound on/off |
| R (after winning) | new seed |

## Under the hood

- `game/game.js` — the whole game: deterministic seeded engine,
  `buildScene()` primitive renderer (the browser paints it on canvas;
  `main.ts` software-renders the identical primitives into the dossier
  screenshots, so they show the real game), creature/quest logic and
  the A* bot. Spatial-grid collision keeps ~700 solids cheap.
- `game/index.html` — page, touch controls and the story briefing.
- `main.ts` — headless front door: bot quest report + dossier hand-in
  (`MAKEFUN_OUTPUT_DIR`), `--serve`, `--shots`.
- `test.mjs` — 50 invariant tests: world-gen determinism, biome
  presence, reachability, movement/collision, every quest transition,
  combat arcs, creature AI, day cycle, scene shape, and full bot
  playthroughs on three seeds. `node test.mjs` exits 0.
- `vendor/makefun-game.ts` — the kit library, byte-for-byte, imported
  by `main.ts` to write `dossier.json`.

MIT licensed. Built for the make.fun open-world bounty — free entry,
no assets were harmed (there are none).
