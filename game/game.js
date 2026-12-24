// Aurelia Wilds - a complete open-world adventure in one file.
// A seeded 3200x2400 world of seven biomes, a village, wandering
// villagers, wildlife with real AI, a five-quest story, a day/night
// cycle with weather, sword combat, collectibles, a minimap and a
// summit finale. Zero assets: every tree, house, creature, cloud and
// letter is drawn procedurally from primitives, so the exact scene
// the browser paints can be software-rendered headlessly for the
// dossier screenshots. The engine is deterministic per seed, which
// is what lets the bot hero finish the whole quest chain in tests.
const AureliaWilds = (() => {
'use strict';
const W = 960, H = 540;                 // viewport
const WORLD_W = 3200, WORLD_H = 2400;   // the open world
const TILE = 40, COLS = WORLD_W / TILE, ROWS = WORLD_H / TILE;
const DAY_LEN = 240;                    // seconds per full day
const NO_INPUT = { x: 0, y: 0, sprint: false, attack: false, interact: false };

// ------------------------------------------------------------------ rng
function mulberry(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const clamp = (v, lo, hi) => v < lo ? lo : v > hi ? hi : v;
const lerp = (a, b, t) => a + (b - a) * t;
const dist = (ax, ay, bx, by) => Math.hypot(bx - ax, by - ay);
const TAU = Math.PI * 2;

// ------------------------------------------------------------ pixel type
// 3x5 glyphs written as five rows of three, '/' between rows.
const GLYPH = {
  A:' # /# #/###/# #/# #', B:'## /# #/## /# #/## ', C:' ##/#  /#  /#  / ##',
  D:'## /# #/# #/# #/## ', E:'###/#  /## /#  /###', F:'###/#  /## /#  /#  ',
  G:' ##/#  /# #/# #/ ##', H:'# #/# #/###/# #/# #', I:'###/ # / # / # /###',
  J:'  #/  #/  #/# #/ # ', K:'# #/# #/## /# #/# #', L:'#  /#  /#  /#  /###',
  M:'# #/###/###/# #/# #', N:'# #/###/###/###/# #', O:' # /# #/# #/# #/ # ',
  P:'## /# #/## /#  /#  ', Q:' # /# #/# #/## / ##', R:'## /# #/## /# #/# #',
  S:' ##/#  / # /  #/## ', T:'###/ # / # / # / # ', U:'# #/# #/# #/# #/###',
  V:'# #/# #/# #/# #/ # ', W:'# #/# #/###/###/# #', X:'# #/# #/ # /# #/# #',
  Y:'# #/# #/ # / # / # ', Z:'###/  #/ # /#  /###',
  0:'###/# #/# #/# #/###', 1:' # /## / # / # /###', 2:'## /  #/ # /#  /###',
  3:'## /  #/ # /  #/## ', 4:'# #/# #/###/  #/  #', 5:'###/#  /## /  #/## ',
  6:' ##/#  /## /# #/ # ', 7:'###/  #/ # / # / # ', 8:' # /# #/ # /# #/ # ',
  9:' # /# #/ ##/  #/## ', ' ':'   /   /   /   /   ', '.':'   /   /   /   / # ',
  ',':'   /   /   / # /#  ', ':':'   / # /   / # /   ', '!':' # / # / # /   / # ',
  '?':'## /  #/ # /   / # ', "'":' # / # /   /   /   ', '-':'   /   /###/   /   ',
  '/':'  #/  #/ # /#  /#  ', '+':'   / # /###/ # /   ', '%':'# #/  #/ # /#  /# #',
  '(':'  #/ # / # / # /  #', ')':'#  / # / # / # /#  ', '=':'   /###/   /###/   ',
  '<':'  #/ # /#  / # /  #', '>':'#  / # /  #/ # /#  ', '*':'# #/ # /###/ # /# #',
  '#':'# #/###/# #/###/# #',
};
function textWidth(s, size) { return s.length * 4 * size - size; }
function drawText(p, s, x, y, size, c) {
  s = String(s).toUpperCase();
  for (let i = 0; i < s.length; i++) {
    const g = GLYPH[s[i]] || GLYPH['?'];
    const rows = g.split('/');
    for (let r = 0; r < 5; r++)
      for (let col = 0; col < 3; col++)
        if (rows[r][col] === '#')
          p.push({ t:'rect', x:x + (i * 4 + col) * size, y:y + r * size,
                   w:size, h:size, c });
  }
}
function drawTextC(p, s, cx, y, size, c) {
  drawText(p, s, cx - textWidth(s, size) / 2, y, size, c);
}

// ------------------------------------------------------------- world gen
// Two value-noise fields (elevation, moisture) decide every tile.
// Landmarks are placed first and the noise is bent around them, so
// the village always sits on a green shore, the summit always rises
// in the north-east and the lake always fills the south-west basin —
// the story geography holds for every seed while the wilds between
// landmarks reshuffle.
const BIOME = { WATER:0, SAND:1, GRASS:2, FOREST:3, MEADOW:4, DESERT:5,
                ROCK:6, SNOW:7, PATH:8, PLAZA:9 };
const BIOME_NAME = ['LAKE','SHORE','GRASSLAND','PINEWOOD','MEADOW',
                    'SUNSCAR DESERT','HIGHLANDS','SUMMIT SNOW','PATH','VILLAGE'];
const VILLAGE = { x: 760, y: 1500 };
const SUMMIT  = { x: 2720, y: 420 };
const LAKE    = { x: 620, y: 2050 };
const SHRINES = [ { x: 1500, y: 900, name:'EMBER SHRINE' },
                  { x: 2350, y: 1500, name:'TIDE SHRINE' },
                  { x: 1150, y: 480, name:'GALE SHRINE' } ];

function noiseField(rng, cells) {
  const g = [];
  for (let i = 0; i <= cells; i++) {
    g.push([]);
    for (let j = 0; j <= cells; j++) g[i].push(rng());
  }
  return (u, v) => {
    const x = clamp(u, 0, 0.999) * cells, y = clamp(v, 0, 0.999) * cells;
    const ix = Math.floor(x), iy = Math.floor(y);
    const fx = x - ix, fy = y - iy;
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    return lerp(lerp(g[iy][ix], g[iy][ix + 1], sx),
                lerp(g[iy + 1][ix], g[iy + 1][ix + 1], sx), sy);
  };
}

function generateWorld(seed) {
  const rng = mulberry(seed);
  const elevN = noiseField(rng, 9), moistN = noiseField(rng, 7);
  const fineN = noiseField(rng, 24);
  const tiles = new Uint8Array(COLS * ROWS);
  const elev = new Float32Array(COLS * ROWS);
  for (let ty = 0; ty < ROWS; ty++) {
    for (let tx = 0; tx < COLS; tx++) {
      const x = tx * TILE + 20, y = ty * TILE + 20;
      let e = elevN(tx / COLS, ty / ROWS) * 0.72 +
              fineN(tx / COLS, ty / ROWS) * 0.28;
      const m = moistN(tx / COLS, ty / ROWS);
      // Bend the land around the story landmarks.
      const dSummit = dist(x, y, SUMMIT.x, SUMMIT.y);
      e += Math.max(0, 1 - dSummit / 950) * 0.85;          // the mountain
      const dLake = dist(x, y, LAKE.x, LAKE.y);
      e -= Math.max(0, 1 - dLake / 720) * 0.62;            // the basin
      const dVil = dist(x, y, VILLAGE.x, VILLAGE.y);
      e = lerp(0.46, e, clamp((dVil - 240) / 420, 0, 1));  // village flat
      for (const sh of SHRINES)
        e = lerp(0.52, e, clamp((dist(x, y, sh.x, sh.y) - 130) / 300, 0, 1));
      // Desert heart in the south-east, forest belt through the middle.
      const desert = clamp((x - 1900) / 700, 0, 1) * clamp((y - 1300) / 600, 0, 1);
      const i = ty * COLS + tx;
      elev[i] = e;
      let b;
      if (e < 0.30) b = BIOME.WATER;
      else if (e < 0.345) b = BIOME.SAND;
      else if (e > 1.02) b = BIOME.SNOW;
      else if (e > 0.86) b = BIOME.ROCK;
      else if (desert > 0.45 && m < 0.72) b = BIOME.DESERT;
      else if (m > 0.58 && e > 0.42) b = BIOME.FOREST;
      else if (m > 0.44) b = BIOME.MEADOW;
      else b = BIOME.GRASS;
      tiles[i] = b;
    }
  }
  // Carve paths village -> shrines -> summit so the story is walkable
  // and the map reads like a place people actually travel.
  const carve = (ax, ay, bx, by) => {
    const steps = Math.ceil(dist(ax, ay, bx, by) / 18);
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const bend = Math.sin(t * Math.PI) * 130;
      const px = lerp(ax, bx, t) + Math.cos(t * 9.1) * bend * 0.35;
      const py = lerp(ay, by, t) + Math.sin(t * 7.3) * bend * 0.35;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const tx = Math.floor(px / TILE) + dx, ty = Math.floor(py / TILE) + dy;
          if (tx < 1 || ty < 1 || tx >= COLS - 1 || ty >= ROWS - 1) continue;
          const i = ty * COLS + tx;
          if (tiles[i] !== BIOME.WATER && tiles[i] !== BIOME.SNOW)
            tiles[i] = BIOME.PATH;
        }
    }
  };
  for (const sh of SHRINES) carve(VILLAGE.x, VILLAGE.y, sh.x, sh.y);
  carve(SHRINES[0].x, SHRINES[0].y, SUMMIT.x, SUMMIT.y);
  carve(VILLAGE.x, VILLAGE.y, LAKE.x + 260, LAKE.y - 240);
  // Village plaza.
  for (let ty = 0; ty < ROWS; ty++)
    for (let tx = 0; tx < COLS; tx++)
      if (dist(tx * TILE + 20, ty * TILE + 20, VILLAGE.x, VILLAGE.y) < 150)
        tiles[ty * COLS + tx] = BIOME.PLAZA;

  const tileAt = (x, y) => {
    const tx = clamp(Math.floor(x / TILE), 0, COLS - 1);
    const ty = clamp(Math.floor(y / TILE), 0, ROWS - 1);
    return tiles[ty * COLS + tx];
  };
  const walkable = (x, y) => {
    if (x < 30 || y < 30 || x > WORLD_W - 30 || y > WORLD_H - 30) return false;
    return tileAt(x, y) !== BIOME.WATER;
  };

  // ---------------------------------------------------------- decor
  const decor = [], solids = [];
  const addSolid = (x, y, r) => solids.push({ x, y, r });
  const scatter = (count, kinds, test) => {
    let placed = 0, guard = 0;
    while (placed < count && guard++ < count * 40) {
      const x = 60 + rng() * (WORLD_W - 120), y = 60 + rng() * (WORLD_H - 120);
      const b = tileAt(x, y);
      if (!test(b, x, y)) continue;
      if (dist(x, y, VILLAGE.x, VILLAGE.y) < 210) continue;
      const kind = kinds[Math.floor(rng() * kinds.length)];
      decor.push({ kind, x, y, s: 0.8 + rng() * 0.55, v: rng() });
      if (kind === 'pine' || kind === 'oak' || kind === 'rock' ||
          kind === 'cactus' || kind === 'ruin') addSolid(x, y, 13);
      placed++;
    }
  };
  scatter(340, ['pine'], b => b === BIOME.FOREST);
  scatter(150, ['oak'], b => b === BIOME.GRASS || b === BIOME.MEADOW);
  scatter(420, ['flower', 'tuft'], b => b === BIOME.MEADOW || b === BIOME.GRASS);
  scatter(90, ['rock'], b => b === BIOME.ROCK || b === BIOME.SNOW || b === BIOME.GRASS);
  scatter(80, ['cactus', 'dune'], b => b === BIOME.DESERT || b === BIOME.SAND);
  scatter(70, ['reed'], b => b === BIOME.SAND);
  scatter(26, ['ruin'], b => b === BIOME.GRASS || b === BIOME.DESERT || b === BIOME.ROCK);
  scatter(120, ['tuft'], b => b === BIOME.FOREST);

  // Village houses around the plaza, doors facing the well.
  const houses = [];
  const houseSpots = [[-190,-120],[-60,-185],[90,-170],[195,-90],
                      [-205,60],[205,70],[-120,175],[60,190],[185,165]];
  const roofs = [[196,84,60],[160,64,84],[84,120,160],[196,140,60],
                 [120,84,170],[70,150,110],[205,100,80],[90,100,190],[180,70,110]];
  houseSpots.forEach(([dx, dy], i) => {
    const hx = VILLAGE.x + dx, hy = VILLAGE.y + dy;
    houses.push({ x: hx, y: hy, w: 92, h: 74, roof: roofs[i % roofs.length],
                  wall: [238,222,196], v: rng() });
    addSolid(hx, hy + 6, 46);
  });
  // Watchtower on the highlands road + summit altar + shrine braziers.
  const tower = { x: 2050, y: 640 };
  addSolid(tower.x, tower.y, 40);
  const braziers = SHRINES.map(sh => ({ x: sh.x, y: sh.y, name: sh.name, lit: false }));
  for (const b of braziers) addSolid(b.x, b.y, 20);
  addSolid(SUMMIT.x, SUMMIT.y, 26);

  // ------------------------------------------------------- pickups
  const pickups = [];
  const placeOn = (kind, count, test, near) => {
    let placed = 0, guard = 0;
    while (placed < count && guard++ < count * 60) {
      const x = near ? near.x + (rng() - 0.5) * near.r * 2 : 80 + rng() * (WORLD_W - 160);
      const y = near ? near.y + (rng() - 0.5) * near.r * 2 : 80 + rng() * (WORLD_H - 160);
      if (!walkable(x, y) || !test(tileAt(x, y), x, y)) continue;
      let dry = 0;   // never strand a pickup on a one-tile island
      for (let a = 0; a < 8; a++)
        if (walkable(x + Math.cos(a / 8 * TAU) * 46, y + Math.sin(a / 8 * TAU) * 46)) dry++;
      if (dry < 6) continue;
      if (pickups.some(q => dist(x, y, q.x, q.y) < 90)) continue;
      pickups.push({ kind, x, y, taken: false, v: rng() });
      placed++;
    }
  };
  // Herbs grow in the meadow belt west of the village (quest 2).
  placeOn('herb', 9, b => b === BIOME.MEADOW || b === BIOME.GRASS || b === BIOME.FOREST,
          { x: 1050, y: 1150, r: 430 });
  // Sun shards hide in every biome (quest 5 wants eight of twelve).
  placeOn('shard', 12, () => true, null);
  placeOn('heart', 6, () => true, null);
  placeOn('coin', 26, b => b === BIOME.PATH || b === BIOME.PLAZA || b === BIOME.GRASS, null);

  // Keep quest spots reachable: no tree may wall off a pickup.
  const keepClear = [...pickups, ...braziers, SUMMIT, VILLAGE];
  for (let i = solids.length - 1; i >= 0; i--)
    if (keepClear.some(q => dist(solids[i].x, solids[i].y, q.x, q.y) < 52))
      solids.splice(i, 1);
  // Spatial grid so collision stays cheap with ~700 solids.
  const solidGrid = new Map();
  for (const q of solids) {
    const key = Math.floor(q.x / 160) + ':' + Math.floor(q.y / 160);
    if (!solidGrid.has(key)) solidGrid.set(key, []);
    solidGrid.get(key).push(q);
  }
  const solidsNear = (x, y) => {
    const out = [], cx = Math.floor(x / 160), cy = Math.floor(y / 160);
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const cell = solidGrid.get((cx + dx) + ':' + (cy + dy));
        if (cell) out.push(...cell);
      }
    return out;
  };
  return { tiles, elev, decor, solids, solidsNear, houses, tower, braziers,
           pickups, tileAt, walkable, seed };
}

// ------------------------------------------------------------ the cast
const VILLAGERS = [
  { name:'ELDER MIRA', role:'elder',   coat:[122,72,150], dx:0,    dy:-70,
    lines:['THE THREE SHRINES HAVE GONE DARK, CHILD.',
           'GATHER MOONHERB, THEN WAKE THE FLAMES.',
           'WHEN ALL THREE BURN, CLIMB TO THE SUMMIT.'] },
  { name:'TOMAS', role:'smith',  coat:[150,84,52],  dx:-120, dy:30,
    lines:['YOUR BLADE IS HONEST STEEL. SWING WITH SPACE.',
           'WOLVES HUNT AT DUSK. DO NOT LET THEM CIRCLE YOU.'] },
  { name:'PIP', role:'child',    coat:[70,160,90],  dx:110,  dy:60,
    lines:['I HID SUN SHARDS ALL OVER AURELIA!',
           'TWELVE OF THEM. BET YOU CANNOT FIND EIGHT.'] },
  { name:'SANA', role:'fisher',  coat:[60,110,180], dx:-40,  dy:120,
    lines:['THE LAKE IS CALM AT DAWN. REEDS MEAN SHALLOWS.',
           'HEARTS GROW BACK IF YOU REST BY THE WELL.'] },
  { name:'OLD BRAM', role:'bard', coat:[180,140,60], dx:130,  dy:-40,
    lines:['I SANG THE SUMMIT ONCE, LONG AGO.',
           'THE SNOW REMEMBERS EVERY FOOTSTEP.'] },
];
const QUESTS = [
  { id:'elder',  title:'SPEAK WITH ELDER MIRA', hint:'FIND THE ELDER BY THE VILLAGE WELL' },
  { id:'herbs',  title:'GATHER MOONHERB',       hint:'MOONHERB GROWS IN THE WEST MEADOWS', need:5 },
  { id:'flames', title:'LIGHT THE THREE SHRINES', hint:'FOLLOW THE PATHS. PRESS E AT EACH BRAZIER', need:3 },
  { id:'wolves', title:'DRIVE OFF THE WOLVES',  hint:'THE PACK HUNTS THE HIGHLAND ROAD AT DUSK', need:3 },
  { id:'shards', title:'COLLECT SUN SHARDS',    hint:'PIP HID TWELVE ACROSS EVERY BIOME', need:8 },
  { id:'summit', title:'CLIMB TO THE SUMMIT',   hint:'THE ALTAR WAITS IN THE NORTH-EAST SNOW' },
];

function createGame(seed) {
  seed = seed == null ? 20261224 : seed;
  const world = generateWorld(seed);
  const rng = mulberry(seed ^ 0x9e3779b9);
  const s = {
    seed, world, rng, phase:'title', time:0, dayT:0.32, weather:'clear',
    weatherT: 26, cam:{ x:VILLAGE.x, y:VILLAGE.y }, shake:0,
    player:{ x:VILLAGE.x, y:VILLAGE.y + 90, vx:0, vy:0, dir:1, face:Math.PI/2,
             hp:10, maxHp:10, stamina:100, speed:0, swing:0, swingCd:0,
             hurt:0, step:0, moving:false },
    quest:0, questCount:0, herbs:0, shards:0, coins:0, wolvesDown:0,
    dialogue:null, toast:'', toastT:0, banner:'', bannerT:0,
    particles:[], floaters:[], birds:[], fireflies:[],
    stats:{ steps:0, swings:0, hits:0, talked:0, explored:new Set() },
    bot:false, paused:false, won:false, winTime:0, deaths:0,
    villagers: VILLAGERS.map(v => ({
      ...v, x:VILLAGE.x + v.dx, y:VILLAGE.y + v.dy, homeX:VILLAGE.x + v.dx,
      homeY:VILLAGE.y + v.dy, tx:VILLAGE.x + v.dx, ty:VILLAGE.y + v.dy,
      wait:rng() * 3, dir:1, step:rng() * 9, line:0 })),
    creatures:[],
  };
  const spawn = (kind, count, test) => {
    let placed = 0, guard = 0;
    while (placed < count && guard++ < count * 60) {
      const x = 100 + rng() * (WORLD_W - 200), y = 100 + rng() * (WORLD_H - 200);
      if (!world.walkable(x, y) || !test(world.tileAt(x, y), x, y)) continue;
      s.creatures.push({ kind, x, y, vx:0, vy:0, dir:1, state:'idle',
        t:rng() * 4, hp: kind === 'wolf' ? 3 : 1, hurt:0, step:rng() * 9,
        homeX:x, homeY:y, tx:x, ty:y, dead:false });
      placed++;
    }
  };
  spawn('rabbit', 16, b => b === BIOME.MEADOW || b === BIOME.GRASS);
  spawn('deer', 12, b => b === BIOME.FOREST || b === BIOME.MEADOW);
  spawn('fox', 7, b => b === BIOME.GRASS || b === BIOME.FOREST || b === BIOME.DESERT);
  // The quest pack dens along the highland road to the summit.
  for (let i = 0; i < 5; i++) {
    const x = 1850 + i * 170 + rng() * 60, y = 760 - i * 55 + rng() * 90;
    s.creatures.push({ kind:'wolf', x, y, vx:0, vy:0, dir:-1, state:'idle',
      t:rng() * 3, hp:3, hurt:0, step:rng() * 9, homeX:x, homeY:y, tx:x, ty:y,
      dead:false, pack:true });
  }
  spawn('wolf', 4, b => b === BIOME.FOREST || b === BIOME.ROCK);
  for (let i = 0; i < 9; i++)
    s.birds.push({ x:rng() * WORLD_W, y:rng() * WORLD_H, a:rng() * TAU,
                   sp:55 + rng() * 45, flap:rng() * 9 });
  for (let i = 0; i < 46; i++)
    s.fireflies.push({ x:rng() * WORLD_W, y:rng() * WORLD_H, ph:rng() * TAU });
  s.stats.explored.add(biomeAt(s, s.player.x, s.player.y));
  return s;
}
function biomeAt(s, x, y) { return s.world.tileAt(x, y); }
function startGame(s) {
  if (s.phase === 'title') {
    s.phase = 'play';
    banner(s, 'AURELIA WILDS', 'SPEAK WITH ELDER MIRA BY THE WELL');
  }
  return s;
}
function banner(s, big, small) { s.banner = big; s.bannerSub = small || ''; s.bannerT = 3.4; }
function toast(s, msg) { s.toast = msg; s.toastT = 3.2; }
function floater(s, x, y, text, c) {
  s.floaters.push({ x, y, text, c: c || [255,240,180], t:0 });
}
function burst(s, x, y, n, c, spd) {
  for (let i = 0; i < n; i++) {
    const a = s.rng() * TAU, v = (0.3 + s.rng() * 0.7) * (spd || 90);
    s.particles.push({ x, y, vx:Math.cos(a) * v, vy:Math.sin(a) * v - 40,
                       t:0, life:0.5 + s.rng() * 0.6, c, r:2 + s.rng() * 3 });
  }
}
function questDef(s) { return QUESTS[Math.min(s.quest, QUESTS.length - 1)]; }
function advanceQuest(s) {
  s.quest++; s.questCount = 0;
  const q = questDef(s);
  banner(s, 'QUEST COMPLETE', q.title + ' - ' + q.hint);
  burst(s, s.player.x, s.player.y - 30, 26, [255,214,110], 130);
}

// Objective marker the HUD arrow and the bot both steer by.
function objective(s) {
  const q = QUESTS[s.quest];
  if (!q) return { x:SUMMIT.x, y:SUMMIT.y, label:'SUMMIT' };
  if (q.id === 'elder') {
    const m = s.villagers[0]; return { x:m.x, y:m.y, label:'ELDER MIRA' };
  }
  if (q.id === 'herbs') {
    const h = nearest(s, s.world.pickups.filter(p => p.kind === 'herb' && !p.taken));
    return h ? { x:h.x, y:h.y, label:'MOONHERB' } : { x:VILLAGE.x, y:VILLAGE.y, label:'VILLAGE' };
  }
  if (q.id === 'flames') {
    const b = nearest(s, s.world.braziers.filter(b => !b.lit));
    return b ? { x:b.x, y:b.y, label:b.name } : { x:SUMMIT.x, y:SUMMIT.y, label:'SUMMIT' };
  }
  if (q.id === 'wolves') {
    const w = nearest(s, s.creatures.filter(c => c.kind === 'wolf' && c.pack && !c.dead));
    return w ? { x:w.x, y:w.y, label:'WOLF PACK' } : { x:SUMMIT.x, y:SUMMIT.y, label:'SUMMIT' };
  }
  if (q.id === 'shards') {
    const h = nearest(s, s.world.pickups.filter(p => p.kind === 'shard' && !p.taken));
    return h ? { x:h.x, y:h.y, label:'SUN SHARD' } : { x:SUMMIT.x, y:SUMMIT.y, label:'SUMMIT' };
  }
  return { x:SUMMIT.x, y:SUMMIT.y, label:'SUMMIT ALTAR' };
}
function nearest(s, list) {
  let best = null, bd = 1e18;
  for (const o of list) {
    const d = dist(s.player.x, s.player.y, o.x, o.y);
    if (d < bd) { bd = d; best = o; }
  }
  return best;
}


// A* over the tile grid - the bot hero (and only the bot) routes
// around lakes and highlands the way a player reading the map would.
function findPath(s, sx, sy, tx, ty) {
  const start = clamp(Math.floor(sy / TILE), 0, ROWS - 1) * COLS +
                clamp(Math.floor(sx / TILE), 0, COLS - 1);
  let goal = clamp(Math.floor(ty / TILE), 0, ROWS - 1) * COLS +
             clamp(Math.floor(tx / TILE), 0, COLS - 1);
  const passable = i => s.world.tiles[i] !== BIOME.WATER;
  if (!passable(goal)) {           // aim at the nearest dry tile
    let best = -1, bd = 1e9;
    for (let i = 0; i < COLS * ROWS; i++) {
      if (!passable(i)) continue;
      const d = Math.abs(i % COLS - goal % COLS) +
                Math.abs(Math.floor(i / COLS) - Math.floor(goal / COLS));
      if (d < bd) { bd = d; best = i; }
    }
    goal = best;
  }
  const cost = i => {
    const b = s.world.tiles[i];
    return b === BIOME.PATH || b === BIOME.PLAZA ? 0.65 :
           b === BIOME.SNOW || b === BIOME.ROCK ? 1.7 :
           b === BIOME.DESERT ? 1.25 : 1;
  };
  const gx = goal % COLS, gy = Math.floor(goal / COLS);
  const open = [start], came = new Map(), gScore = new Map([[start, 0]]);
  const fScore = new Map([[start, 0]]);
  const seen = new Set();
  while (open.length) {
    let bi = 0;
    for (let i = 1; i < open.length; i++)
      if (fScore.get(open[i]) < fScore.get(open[bi])) bi = i;
    const cur = open.splice(bi, 1)[0];
    if (cur === goal) {
      const path = [];
      let n = cur;
      while (n !== start) {
        path.push({ x:(n % COLS) * TILE + 20, y:Math.floor(n / COLS) * TILE + 20 });
        n = came.get(n);
      }
      return path.reverse();
    }
    if (seen.has(cur)) continue;
    seen.add(cur);
    const cx = cur % COLS, cy = Math.floor(cur / COLS);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const nx = cx + dx, ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS) continue;
      const ni = ny * COLS + nx;
      if (!passable(ni)) continue;
      const g = gScore.get(cur) + cost(ni) * (dx && dy ? 1.41 : 1);
      if (g < (gScore.get(ni) ?? 1e18)) {
        came.set(ni, cur); gScore.set(ni, g);
        fScore.set(ni, g + Math.hypot(gx - nx, gy - ny));
        open.push(ni);
      }
    }
  }
  return [];
}

// ----------------------------------------------------------------- bot
// The demo hero plays the real quest chain: steers to the objective
// with obstacle feelers, talks, gathers, lights, fights and climbs.
function botInput(s) {
  const p = s.player, o = objective(s);
  const input = { x:0, y:0, sprint:true, attack:false, interact:false };
  const d = dist(p.x, p.y, o.x, o.y);
  // Fight anything hostile in reach first.
  const foe = nearest(s, s.creatures.filter(c =>
    c.kind === 'wolf' && !c.dead && dist(p.x, p.y, c.x, c.y) < 74));
  if (foe) {
    input.attack = p.swingCd <= 0;
    const fd = dist(p.x, p.y, foe.x, foe.y);
    if (fd > 44) { input.x = (foe.x - p.x) / fd; input.y = (foe.y - p.y) / fd; }
    return input;
  }
  const qid = QUESTS[s.quest] && QUESTS[s.quest].id;
  const stopAt = (qid === 'herbs' || qid === 'shards') ? 22 : 56;
  if (d < stopAt) { input.interact = true; input.sprint = false; return input; }
  // Route with A*, refreshed when the objective moves or every 4s.
  const key = Math.round(o.x / 40) + ':' + Math.round(o.y / 40);
  if (!s._botPath || s._botKey !== key || s.time - (s._botAt || 0) > 4) {
    s._botPath = findPath(s, p.x, p.y, o.x, o.y);
    s._botKey = key; s._botAt = s.time;
  }
  while (s._botPath.length &&
         dist(p.x, p.y, s._botPath[0].x, s._botPath[0].y) < 34)
    s._botPath.shift();
  // Unstuck: wedged on a tree for a second -> sidestep, alternating.
  if (!s._botMark || s.time - s._botMark.t > 1.1) {
    if (s._botMark && dist(p.x, p.y, s._botMark.x, s._botMark.y) < 9)
      s._botSideUntil = s.time + 0.75, s._botSide = -(s._botSide || 1);
    s._botMark = { x:p.x, y:p.y, t:s.time };
  }
  const wp = s._botPath.length > 2 ? s._botPath[1] : o;
  const wd = Math.max(1, dist(p.x, p.y, wp.x, wp.y));
  let ax = (wp.x - p.x) / wd, ay = (wp.y - p.y) / wd;
  // Feelers: if the way ahead is water or solid, slide sideways.
  const blocked = (fx, fy) => !s.world.walkable(p.x + fx * 54, p.y + fy * 54) ||
    s.world.solidsNear(p.x + fx * 54, p.y + fy * 54).some(q => dist(p.x + fx * 54, p.y + fy * 54, q.x, q.y) < q.r + 14);
  if (!s._botPath.length && blocked(ax, ay)) {
    const side = Math.sin(s.time * 0.7) > 0 ? 1 : -1;
    const rx = -ay * side, ry = ax * side;
    if (!blocked(rx, ry)) { ax = rx; ay = ry; }
    else if (!blocked(-rx, -ry)) { ax = -rx; ay = -ry; }
  }
  if (s.time < (s._botSideUntil || 0)) {
    const side = s._botSide || 1;
    const rx = -ay * side, ry = ax * side;
    ax = rx; ay = ry;
  }
  input.x = ax; input.y = ay;
  input.sprint = p.stamina > 28;
  return input;
}

// --------------------------------------------------------------- update
function collide(s, e, r) {
  for (const q of s.world.solidsNear(e.x, e.y)) {
    const d = dist(e.x, e.y, q.x, q.y), min = q.r + r;
    if (d > 0.01 && d < min) {
      e.x = q.x + (e.x - q.x) / d * min;
      e.y = q.y + (e.y - q.y) / d * min;
    }
  }
}
function tryMove(s, e, dx, dy, r) {
  if (s.world.walkable(e.x + dx, e.y)) e.x += dx;
  if (s.world.walkable(e.x, e.y + dy)) e.y += dy;
  collide(s, e, r);
  e.x = clamp(e.x, 34, WORLD_W - 34);
  e.y = clamp(e.y, 34, WORLD_H - 34);
}

function interact(s) {
  const p = s.player;
  // Villagers first: talk, and the elder opens the story.
  for (const v of s.villagers) {
    if (dist(p.x, p.y, v.x, v.y) < 62) {
      s.dialogue = { name:v.name, text:v.lines[v.line % v.lines.length], t:4.2 };
      v.line++; s.stats.talked++;
      if (v.role === 'elder' && s.quest === 0) {
        s.dialogue.text = v.lines[0] + ' ' + v.lines[1];
        advanceQuest(s);
      }
      return;
    }
  }
  for (const b of s.world.braziers) {
    if (!b.lit && dist(p.x, p.y, b.x, b.y) < 76) {
      b.lit = true;
      burst(s, b.x, b.y - 26, 40, [255,150,60], 150);
      burst(s, b.x, b.y - 26, 18, [255,220,130], 90);
      floater(s, b.x, b.y - 70, b.name + ' LIT', [255,200,110]);
      if (s.quest === 2) {
        s.questCount++;
        if (s.questCount >= 3) { advanceQuest(s); return; }
        toast(s, b.name + ' BURNS - ' + s.questCount + ' OF 3 SHRINES');
      } else toast(s, b.name + ' BURNS BRIGHT');
      return;
    }
  }
  if (dist(p.x, p.y, SUMMIT.x, SUMMIT.y) < 84) {
    if (s.quest >= 5) winGame(s);
    else toast(s, 'THE ALTAR SLEEPS. FINISH THE QUESTS FIRST.');
  }
}
function winGame(s) {
  s.phase = 'won'; s.won = true; s.winTime = s.time;
  s.dayT = 0.32; s.weather = 'clear'; s.bannerT = 0; s.toastT = 0;
  banner(s, 'DAWN OF AURELIA', 'THE SHRINES BURN AND THE SUMMIT SINGS');
  for (let i = 0; i < 5; i++)
    burst(s, SUMMIT.x + (s.rng() - 0.5) * 320, SUMMIT.y - 60 - s.rng() * 160,
          34, [[255,214,110],[140,220,255],[255,150,190],[160,255,180],[255,170,90]][i], 170);
}
function stars(s) {
  let n = 1;
  if (s.shards >= 10) n++;
  if (s.deaths === 0 && s.winTime < 900) n++;
  return n;
}

function swingSword(s) {
  const p = s.player;
  if (p.swingCd > 0) return;
  p.swing = 0.22; p.swingCd = 0.42; s.stats.swings++;
  for (const c of s.creatures) {
    if (c.dead) continue;
    const d = dist(p.x, p.y, c.x, c.y);
    if (d > 78) continue;
    const ang = Math.atan2(c.y - p.y, c.x - p.x);
    let diff = Math.abs(ang - p.face);
    if (diff > Math.PI) diff = TAU - diff;
    if (diff > 1.25 && d > 34) continue;
    c.hp--; c.hurt = 0.35; s.stats.hits++;
    c.vx += Math.cos(ang) * 260; c.vy += Math.sin(ang) * 260;
    burst(s, c.x, c.y - 14, 8, c.kind === 'wolf' ? [200,90,90] : [255,240,200], 110);
    if (c.hp <= 0) {
      c.dead = true;
      burst(s, c.x, c.y - 10, 22, [220,225,235], 120);
      if (c.kind === 'wolf') {
        s.wolvesDown++;
        floater(s, c.x, c.y - 44, 'WOLF DRIVEN OFF', [255,210,150]);
        if (s.quest === 3 && c.pack) {
          s.questCount++;
          if (s.questCount >= 3) advanceQuest(s);
          else toast(s, 'THE PACK THINS - ' + s.questCount + ' OF 3');
        }
      } else floater(s, c.x, c.y - 40, 'POOF', [230,240,255]);
    } else if (c.kind === 'wolf') c.state = 'chase';
  }
}

function updateCreatures(s, dt) {
  const p = s.player;
  const night = s.dayT > 0.78 || s.dayT < 0.22;
  for (const c of s.creatures) {
    if (c.dead) continue;
    c.t -= dt; c.hurt = Math.max(0, c.hurt - dt);
    const dp = dist(c.x, c.y, p.x, p.y);
    let tx = 0, ty = 0, spd = 0;
    if (c.kind === 'wolf') {
      const aggro = c.pack && s.quest >= 3 ? 330 : night ? 280 : 190;
      if (dp < aggro && s.phase === 'play') c.state = 'chase';
      else if (dp > aggro + 160) c.state = 'idle';
      if (c.state === 'chase') {
        // Circle-strafe a little so the pack feels alive, then lunge.
        const a = Math.atan2(p.y - c.y, p.x - c.x) +
                  Math.sin(s.time * 1.7 + c.homeX) * (dp > 90 ? 0.35 : 0.05);
        tx = Math.cos(a); ty = Math.sin(a); spd = dp > 70 ? 168 : 196;
        if (dp < 40 && p.hurt <= 0 && s.phase === 'play') {
          p.hp -= 1; p.hurt = 0.9; s.shake = 5;
          burst(s, p.x, p.y - 20, 10, [230,90,90], 120);
          floater(s, p.x, p.y - 52, '-1 HP', [255,140,140]);
          if (p.hp <= 0) {
            s.deaths++; p.hp = p.maxHp; p.x = VILLAGE.x; p.y = VILLAGE.y + 90;
            banner(s, 'THE VILLAGE CARRIES YOU HOME', 'SANA PATCHES YOU UP BY THE WELL');
          }
        }
      }
    } else if (c.kind === 'rabbit' || c.kind === 'deer') {
      if (dp < (c.kind === 'rabbit' ? 130 : 170)) {
        const a = Math.atan2(c.y - p.y, c.x - p.x);
        tx = Math.cos(a); ty = Math.sin(a);
        spd = c.kind === 'rabbit' ? 215 : 235; c.state = 'flee';
      } else c.state = 'idle';
    } else if (c.kind === 'fox') {
      if (dp < 110) {
        const a = Math.atan2(c.y - p.y, c.x - p.x) + 0.6;
        tx = Math.cos(a); ty = Math.sin(a); spd = 190; c.state = 'flee';
      } else c.state = 'idle';
    }
    if (c.state === 'idle') {
      if (c.t <= 0) {
        c.t = 1.6 + s.rng() * 3.4;
        if (s.rng() < 0.45) { c.tx = c.x; c.ty = c.y; }
        else {
          c.tx = c.homeX + (s.rng() - 0.5) * 340;
          c.ty = c.homeY + (s.rng() - 0.5) * 340;
        }
      }
      const d = dist(c.x, c.y, c.tx, c.ty);
      if (d > 8) { tx = (c.tx - c.x) / d; ty = (c.ty - c.y) / d; spd = 46; }
    }
    c.vx = lerp(c.vx, tx * spd, 1 - Math.pow(0.0018, dt));
    c.vy = lerp(c.vy, ty * spd, 1 - Math.pow(0.0018, dt));
    tryMove(s, c, c.vx * dt, c.vy * dt, 12);
    if (Math.abs(c.vx) > 6) c.dir = c.vx > 0 ? 1 : -1;
    c.step += Math.hypot(c.vx, c.vy) * dt * 0.055;
  }
}

function updateVillagers(s, dt) {
  for (const v of s.villagers) {
    const d = dist(v.x, v.y, v.tx, v.ty);
    if (d < 10) {
      v.wait -= dt;
      if (v.wait <= 0) {
        v.wait = 2 + s.rng() * 4;
        v.tx = v.homeX + (s.rng() - 0.5) * 190;
        v.ty = v.homeY + (s.rng() - 0.5) * 150;
      }
    } else {
      const sp = 52 * dt;
      tryMove(s, v, (v.tx - v.x) / d * sp, (v.ty - v.y) / d * sp, 12);
      v.dir = v.tx > v.x ? 1 : -1;
      v.step += dt * 7;
    }
  }
}

function update(s, input, dt) {
  input = input || NO_INPUT;
  dt = Math.min(dt, 0.05);
  s.time += dt;
  s.dayT = (s.dayT + dt / DAY_LEN) % 1;
  s.weatherT -= dt;
  if (s.weatherT <= 0) {
    s.weatherT = 34 + s.rng() * 40;
    s.weather = s.rng() < 0.3 ? 'rain' : 'clear';
    if (s.weather === 'rain' && s.phase === 'play') toast(s, 'RAIN SWEEPS THE WILDS');
  }
  s.toastT = Math.max(0, s.toastT - dt);
  s.bannerT = Math.max(0, s.bannerT - dt);
  if (s.dialogue) { s.dialogue.t -= dt; if (s.dialogue.t <= 0) s.dialogue = null; }
  s.shake = Math.max(0, s.shake - dt * 22);
  for (const b of s.birds) {
    b.x += Math.cos(b.a) * b.sp * dt; b.y += Math.sin(b.a) * b.sp * dt;
    b.flap += dt * 9;
    if (b.x < -80 || b.x > WORLD_W + 80 || b.y < -80 || b.y > WORLD_H + 80) {
      b.a = Math.atan2(WORLD_H / 2 - b.y, WORLD_W / 2 - b.x) + (s.rng() - 0.5);
    }
  }
  s.particles = s.particles.filter(q => {
    q.t += dt; q.x += q.vx * dt; q.y += q.vy * dt; q.vy += 190 * dt;
    return q.t < q.life;
  });
  s.floaters = s.floaters.filter(f => { f.t += dt; f.y -= dt * 34; return f.t < 1.7; });
  updateVillagers(s, dt);
  updateCreatures(s, dt);

  const p = s.player;
  if (s.phase === 'play' && !s.paused) {
    if (s.bot) input = botInput(s);
    let mx = input.x || 0, my = input.y || 0;
    const ml = Math.hypot(mx, my);
    if (ml > 1) { mx /= ml; my /= ml; }
    const wantSprint = input.sprint && ml > 0.1 && p.stamina > 1;
    const speed = wantSprint ? 322 : 208;
    p.stamina = clamp(p.stamina + (wantSprint ? -26 : 20) * dt, 0, 100);
    p.moving = ml > 0.1;
    p.speed = p.moving ? speed : 0;
    if (p.moving) {
      p.face = Math.atan2(my, mx);
      if (Math.abs(mx) > 0.15) p.dir = mx > 0 ? 1 : -1;
      p.step += dt * (wantSprint ? 13 : 9.5);
      s.stats.steps += speed * dt;
    }
    tryMove(s, p, mx * speed * dt, my * speed * dt, 14);
    p.swing = Math.max(0, p.swing - dt);
    p.swingCd = Math.max(0, p.swingCd - dt);
    p.hurt = Math.max(0, p.hurt - dt);
    if (input.attack) swingSword(s);
    if (input.interact && !s._interactHeld) interact(s);
    s._interactHeld = !!input.interact;
    // Pickups.
    for (const q of s.world.pickups) {
      if (q.taken || dist(p.x, p.y, q.x, q.y) > 34) continue;
      q.taken = true;
      if (q.kind === 'herb') {
        s.herbs++; burst(s, q.x, q.y - 12, 12, [140,255,170], 90);
        floater(s, q.x, q.y - 40, 'MOONHERB ' + s.herbs, [170,255,190]);
        if (s.quest === 1) {
          s.questCount = s.herbs;
          if (s.herbs >= 5) advanceQuest(s);
        }
      } else if (q.kind === 'shard') {
        s.shards++; burst(s, q.x, q.y - 14, 20, [255,214,110], 130);
        floater(s, q.x, q.y - 44, 'SUN SHARD ' + s.shards + '/12', [255,224,140]);
        if (s.quest === 4) {
          s.questCount = s.shards;
          if (s.shards >= 8) advanceQuest(s);
        }
      } else if (q.kind === 'heart') {
        p.hp = Math.min(p.maxHp, p.hp + 3);
        burst(s, q.x, q.y - 12, 14, [255,140,170], 90);
        floater(s, q.x, q.y - 40, '+3 HP', [255,170,195]);
      } else {
        s.coins++; floater(s, q.x, q.y - 36, '+1 COIN', [255,230,150]);
        burst(s, q.x, q.y - 10, 6, [255,230,150], 70);
      }
    }
    const b = biomeAt(s, p.x, p.y);
    if (!s.stats.explored.has(b)) {
      s.stats.explored.add(b);
      toast(s, 'DISCOVERED: ' + BIOME_NAME[b]);
    }
    // Resting by the well slowly heals.
    if (dist(p.x, p.y, VILLAGE.x, VILLAGE.y) < 120)
      p.hp = Math.min(p.maxHp, p.hp + dt * 0.25);
  }
  // Camera: smooth follow, clamped to the world; title drifts over
  // the village so the poster shot is alive.
  const focus = s.phase === 'title'
    ? { x: VILLAGE.x + Math.sin(s.time * 0.11) * 190,
        y: VILLAGE.y - 60 + Math.cos(s.time * 0.09) * 120 }
    : p;
  const k = 1 - Math.pow(0.0016, dt);
  s.cam.x = lerp(s.cam.x, focus.x, k);
  s.cam.y = lerp(s.cam.y, focus.y, k);
  s.cam.x = clamp(s.cam.x, W / 2, WORLD_W - W / 2);
  s.cam.y = clamp(s.cam.y, H / 2, WORLD_H - H / 2);
  return s;
}

// -------------------------------------------------------------- drawing
const TILE_COLORS = [
  [52,130,190],[232,214,160],[104,176,92],[62,138,82],[128,196,96],
  [238,198,128],[138,134,140],[240,246,252],[206,178,128],[214,196,164]];
function hash2(x, y) {
  let h = (x * 374761393 + y * 668265263) ^ 0x5bf03635;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function shade(c, f, a) {
  const out = [clamp(c[0] * f, 0, 255), clamp(c[1] * f, 0, 255),
               clamp(c[2] * f, 0, 255)];
  if (a != null) out.push(a);
  return out;
}
// Daylight 0..1 and a tint colour for the hour: dawn gold, noon
// clear, dusk ember, night indigo.
function daylight(dayT) {
  const sun = Math.sin((dayT - 0.25) * TAU);   // peaks at noon (0.5)
  return clamp(0.5 + sun * 0.62, 0.06, 1);
}
function skyTint(dayT) {
  const d = daylight(dayT);
  if (d > 0.82) return null;
  if (dayT > 0.68 && dayT < 0.86) return [255,140,70, 0.16];   // dusk
  if (dayT > 0.16 && dayT < 0.34) return [255,190,110, 0.13]; // dawn
  return [24,32,84, 0.42 * (1 - d)];                            // night
}

function drawTree(p, x, y, s, pine) {
  p.push({ t:'circle', x, y:y + 4, r:15 * s, c:[30,60,40,0.28] });
  p.push({ t:'rect', x:x - 3 * s, y:y - 12 * s, w:6 * s, h:16 * s, c:[110,78,48] });
  if (pine) {
    const greens = [[34,96,58],[42,118,68],[54,140,80]];
    for (let i = 0; i < 3; i++) {
      const wdt = (30 - i * 7) * s, top = y - (18 + i * 17) * s;
      p.push({ t:'poly', pts:[[x - wdt / 2, top + 24 * s],[x + wdt / 2, top + 24 * s],
                              [x, top]], c:greens[i] });
    }
  } else {
    p.push({ t:'circle', x:x - 11 * s, y:y - 26 * s, r:15 * s, c:[58,146,74] });
    p.push({ t:'circle', x:x + 11 * s, y:y - 26 * s, r:15 * s, c:[66,158,80] });
    p.push({ t:'circle', x:x, y:y - 40 * s, r:17 * s, c:[78,172,90] });
    p.push({ t:'circle', x:x - 5 * s, y:y - 46 * s, r:6 * s, c:[120,205,120,0.8] });
  }
}
function drawHouse(p, hse, x, y, night) {
  const w = hse.w, hh = hse.h;
  p.push({ t:'rrect', x:x - w / 2 + 4, y:y - hh / 2 + 10, w, h:hh, r:6, c:[40,50,40,0.25] });
  p.push({ t:'rrect', x:x - w / 2, y:y - hh / 2, w, h:hh, r:5, c:hse.wall });
  p.push({ t:'poly', pts:[[x - w / 2 - 9, y - hh / 2 + 16],[x + w / 2 + 9, y - hh / 2 + 16],
                          [x, y - hh / 2 - 34]], c:hse.roof });
  p.push({ t:'poly', pts:[[x - w / 2 - 9, y - hh / 2 + 16],[x, y - hh / 2 - 34],
                          [x, y - hh / 2 + 16]], c:shade(hse.roof, 1.14) });
  p.push({ t:'rect', x:x - 9, y:y + 6, w:18, h:30, c:[116,80,50] });
  p.push({ t:'circle', x:x + 5, y:y + 21, r:2.4, c:[240,210,120] });
  const win = night ? [255,206,110] : [150,196,226];
  for (const dx of [-30, 30]) {
    p.push({ t:'rrect', x:x + dx - 8, y:y - 4, w:16, h:15, r:2, c:win });
    p.push({ t:'line', x1:x + dx, y1:y - 4, x2:x + dx, y2:y + 11, w:2, c:[116,80,50] });
  }
  p.push({ t:'rect', x:x + w / 2 - 20, y:y - hh / 2 - 30, w:11, h:22, c:[150,110,96] });
}
function drawFigure(p, x, y, dir, step, coat, skin, hair, opts) {
  opts = opts || {};
  const bob = Math.abs(Math.sin(step)) * 2.4;
  const swingLeg = Math.sin(step) * 6;
  p.push({ t:'circle', x, y:y + 15, r:12, c:[26,44,34,0.30] });
  p.push({ t:'line', x1:x - 4, y1:y + 4, x2:x - 4 + swingLeg * dir, y2:y + 15,
           w:5, c:opts.legs || [70,66,88] });
  p.push({ t:'line', x1:x + 4, y1:y + 4, x2:x + 4 - swingLeg * dir, y2:y + 15,
           w:5, c:opts.legs || [70,66,88] });
  p.push({ t:'rrect', x:x - 9, y:y - 16 - bob, w:18, h:23, r:6, c:coat });
  p.push({ t:'rect', x:x - 9, y:y - 2 - bob, w:18, h:4, c:shade(coat, 0.72) });
  if (opts.scarf) p.push({ t:'rrect', x:x - 8, y:y - 19 - bob, w:16, h:6, r:3,
                           c:opts.scarf });
  p.push({ t:'circle', x, y:y - 25 - bob, r:9.5, c:skin });
  p.push({ t:'poly', pts:[[x - 10, y - 27 - bob],[x + 10, y - 27 - bob],
                          [x + 7, y - 37 - bob],[x - 7, y - 37 - bob]], c:hair });
  p.push({ t:'circle', x:x + dir * 4.5, y:y - 24 - bob, r:1.7, c:[34,30,40] });
  if (opts.hat) {
    p.push({ t:'poly', pts:[[x - 13, y - 31 - bob],[x + 13, y - 31 - bob],
                            [x + 3 * dir, y - 52 - bob]], c:opts.hat });
    p.push({ t:'circle', x:x + 3 * dir, y:y - 52 - bob, r:3.4, c:[255,230,150] });
  }
}
function drawCreature(p, c, x, y, time) {
  const d = c.dir, hurt = c.hurt > 0;
  const body = hurt ? [255,150,150] : null;
  p.push({ t:'circle', x, y:y + 8, r:13, c:[26,44,34,0.28] });
  if (c.kind === 'rabbit') {
    const hop = Math.abs(Math.sin(c.step * 1.6)) * 7;
    p.push({ t:'circle', x, y:y - hop, r:10, c:body || [238,236,240] });
    p.push({ t:'circle', x:x + d * 9, y:y - 4 - hop, r:7, c:body || [244,242,246] });
    p.push({ t:'line', x1:x + d * 6, y1:y - 9 - hop, x2:x + d * 3, y2:y - 24 - hop,
             w:4, c:body || [238,236,240] });
    p.push({ t:'line', x1:x + d * 10, y1:y - 9 - hop, x2:x + d * 10, y2:y - 25 - hop,
             w:4, c:[250,190,205] });
    p.push({ t:'circle', x:x + d * 12, y:y - 5 - hop, r:1.6, c:[40,36,48] });
  } else if (c.kind === 'deer') {
    const leg = Math.sin(c.step) * 7;
    for (const dx of [-11, 11])
      p.push({ t:'line', x1:x + dx, y1:y + 2, x2:x + dx + leg * d * (dx < 0 ? 1 : -1),
               y2:y + 15, w:4, c:[150,108,72] });
    p.push({ t:'rrect', x:x - 18, y:y - 14, w:36, h:19, r:9, c:body || [176,128,84] });
    p.push({ t:'circle', x:x - 6, y:y - 8, r:3, c:[240,226,200,0.85] });
    p.push({ t:'circle', x:x + 5, y:y - 5, r:2.6, c:[240,226,200,0.85] });
    p.push({ t:'line', x1:x + d * 15, y1:y - 10, x2:x + d * 24, y2:y - 26, w:7,
             c:body || [176,128,84] });
    p.push({ t:'circle', x:x + d * 27, y:y - 29, r:7.5, c:body || [188,140,94] });
    p.push({ t:'line', x1:x + d * 24, y1:y - 35, x2:x + d * 18, y2:y - 48, w:3,
             c:[220,200,170] });
    p.push({ t:'line', x1:x + d * 28, y1:y - 35, x2:x + d * 30, y2:y - 50, w:3,
             c:[220,200,170] });
    p.push({ t:'circle', x:x + d * 30, y:y - 30, r:1.7, c:[40,32,28] });
  } else if (c.kind === 'fox') {
    const leg = Math.sin(c.step * 1.3) * 6;
    for (const dx of [-9, 9])
      p.push({ t:'line', x1:x + dx, y1:y + 2, x2:x + dx + leg * d, y2:y + 13, w:4,
               c:[196,110,58] });
    p.push({ t:'poly', pts:[[x - d * 14, y - 6],[x - d * 30, y - 16 - Math.sin(time * 6) * 3],
                            [x - d * 26, y + 2]], c:body || [222,128,64] });
    p.push({ t:'rrect', x:x - 16, y:y - 13, w:32, h:16, r:8, c:body || [232,140,72] });
    p.push({ t:'poly', pts:[[x + d * 12, y - 16],[x + d * 28, y - 8],[x + d * 12, y - 2]],
             c:body || [238,152,84] });
    p.push({ t:'poly', pts:[[x + d * 13, y - 15],[x + d * 16, y - 25],[x + d * 19, y - 14]],
             c:[196,110,58] });
    p.push({ t:'circle', x:x + d * 20, y:y - 10, r:1.7, c:[40,32,28] });
  } else { // wolf
    const leg = Math.sin(c.step * 1.25) * 8;
    for (const dx of [-13, 13])
      p.push({ t:'line', x1:x + dx, y1:y + 3, x2:x + dx + leg * d * (dx < 0 ? 1 : -1),
               y2:y + 17, w:5, c:[88,92,108] });
    p.push({ t:'poly', pts:[[x - d * 18, y - 8],[x - d * 36, y - 2],[x - d * 18, y + 3]],
             c:body || [104,110,128] });
    p.push({ t:'rrect', x:x - 21, y:y - 16, w:42, h:21, r:10, c:body || [118,124,144] });
    p.push({ t:'rrect', x:x - 21, y:y - 16, w:42, h:8, r:4, c:body || [92,98,118] });
    p.push({ t:'poly', pts:[[x + d * 16, y - 20],[x + d * 38, y - 11],[x + d * 16, y - 3]],
             c:body || [128,134,154] });
    p.push({ t:'poly', pts:[[x + d * 17, y - 19],[x + d * 20, y - 30],[x + d * 24, y - 18]],
             c:[88,92,108] });
    p.push({ t:'circle', x:x + d * 27, y:y - 14, r:2.2, c:[255,90,80] });
    p.push({ t:'poly', pts:[[x + d * 33, y - 8],[x + d * 36, y - 3],[x + d * 30, y - 4]],
             c:[245,245,250] });
    if (c.hp < 3)
      for (let i = 0; i < 3; i++)
        p.push({ t:'rect', x:x - 15 + i * 11, y:y - 34, w:9, h:4,
                 c: i < c.hp ? [255,110,100] : [70,70,84] });
  }
}

function buildScene(s) {
  const p = [];
  const camX = s.cam.x - W / 2 + (s.shake ? Math.sin(s.time * 61) * s.shake : 0);
  const camY = s.cam.y - H / 2 + (s.shake ? Math.cos(s.time * 53) * s.shake : 0);
  const X = wx => wx - camX, Y = wy => wy - camY;
  const night = daylight(s.dayT) < 0.45;
  // --- ground tiles (culled to the viewport)
  const tx0 = clamp(Math.floor(camX / TILE), 0, COLS - 1);
  const ty0 = clamp(Math.floor(camY / TILE), 0, ROWS - 1);
  const tx1 = clamp(tx0 + Math.ceil(W / TILE) + 1, 0, COLS - 1);
  const ty1 = clamp(ty0 + Math.ceil(H / TILE) + 1, 0, ROWS - 1);
  for (let ty = ty0; ty <= ty1; ty++) {
    for (let tx = tx0; tx <= tx1; tx++) {
      const b = s.world.tiles[ty * COLS + tx];
      const hsh = hash2(tx, ty);
      let c = shade(TILE_COLORS[b], 0.93 + hsh * 0.14);
      if (b === BIOME.WATER) {
        const wave = Math.sin(s.time * 1.6 + tx * 0.8 + ty * 1.3) * 0.06;
        c = shade(TILE_COLORS[b], 0.95 + wave + hsh * 0.08);
      }
      p.push({ t:'rect', x:X(tx * TILE), y:Y(ty * TILE), w:TILE + 1, h:TILE + 1, c });
      if (b === BIOME.WATER && hsh > 0.72) {
        const sx = X(tx * TILE) + 8 + hsh * 22, sy = Y(ty * TILE) + 10 + hsh * 18;
        const tw = 0.35 + 0.3 * Math.sin(s.time * 3 + hsh * 40);
        p.push({ t:'line', x1:sx - 6, y1:sy, x2:sx + 6, y2:sy, w:2,
                 c:[210,240,255, tw] });
      }
      if ((b === BIOME.GRASS || b === BIOME.MEADOW || b === BIOME.FOREST) && hsh > 0.8) {
        const gx = X(tx * TILE) + 6 + hsh * 26, gy = Y(ty * TILE) + 30;
        p.push({ t:'line', x1:gx, y1:gy, x2:gx - 3, y2:gy - 8, w:2, c:[70,150,80,0.8] });
        p.push({ t:'line', x1:gx + 4, y1:gy, x2:gx + 7, y2:gy - 9, w:2, c:[80,162,88,0.8] });
      }
      if (b === BIOME.SNOW && hsh > 0.85)
        p.push({ t:'circle', x:X(tx * TILE) + 12 + hsh * 16, y:Y(ty * TILE) + 14,
                 r:2, c:[255,255,255,0.9] });
    }
  }
  // --- y-sorted world objects
  const drawables = [];
  const inView = (x, y, m) => x > camX - m && x < camX + W + m &&
                               y > camY - m && y < camY + H + m;
  for (const d of s.world.decor) {
    if (!inView(d.x, d.y, 90)) continue;
    drawables.push({ y:d.y, fn:() => {
      const x = X(d.x), y = Y(d.y), sc = d.s;
      if (d.kind === 'pine') drawTree(p, x, y, sc, true);
      else if (d.kind === 'oak') drawTree(p, x, y, sc, false);
      else if (d.kind === 'rock') {
        p.push({ t:'poly', pts:[[x - 16 * sc, y + 8],[x - 8 * sc, y - 14 * sc],
                                [x + 6 * sc, y - 18 * sc],[x + 17 * sc, y + 8]],
                 c:[148,146,154] });
        p.push({ t:'poly', pts:[[x - 8 * sc, y - 14 * sc],[x + 6 * sc, y - 18 * sc],
                                [x + 2 * sc, y + 2]], c:[172,170,180] });
      } else if (d.kind === 'cactus') {
        p.push({ t:'rrect', x:x - 6 * sc, y:y - 34 * sc, w:12 * sc, h:38 * sc, r:6 * sc,
                 c:[64,150,96] });
        p.push({ t:'rrect', x:x + 8 * sc, y:y - 24 * sc, w:8 * sc, h:16 * sc, r:4 * sc,
                 c:[72,162,104] });
        p.push({ t:'circle', x, y:y - 36 * sc, r:4 * sc, c:[250,150,180] });
      } else if (d.kind === 'dune') {
        p.push({ t:'poly', pts:[[x - 34 * sc, y + 8],[x, y - 12 * sc],[x + 36 * sc, y + 8]],
                 c:[246,214,150,0.75] });
      } else if (d.kind === 'flower') {
        const cols = [[250,140,180],[255,220,110],[190,160,255],[255,160,120]];
        for (let i = 0; i < 4; i++) {
          const fx = x + (hash2(d.x + i, d.y) - 0.5) * 30;
          const fy = y + (hash2(d.x, d.y + i) - 0.5) * 20;
          p.push({ t:'circle', x:fx, y:fy, r:3.2, c:cols[Math.floor(d.v * 4 + i) % 4] });
          p.push({ t:'circle', x:fx, y:fy, r:1.3, c:[255,246,200] });
        }
      } else if (d.kind === 'tuft') {
        for (let i = -1; i <= 1; i++)
          p.push({ t:'line', x1:x + i * 5, y1:y + 4, x2:x + i * 8, y2:y - 9 - d.v * 5,
                   w:2.4, c:[76,156,84] });
      } else if (d.kind === 'reed') {
        for (let i = -1; i <= 1; i++) {
          p.push({ t:'line', x1:x + i * 6, y1:y + 6, x2:x + i * 8, y2:y - 24, w:2.6,
                   c:[96,158,96] });
          p.push({ t:'rrect', x:x + i * 8 - 2.4, y:y - 30, w:4.8, h:11, r:2.4,
                   c:[140,104,66] });
        }
      } else if (d.kind === 'ruin') {
        p.push({ t:'rrect', x:x - 7, y:y - 34 * sc, w:14, h:38 * sc, r:3, c:[186,178,166] });
        p.push({ t:'rrect', x:x - 11, y:y - 40 * sc, w:22, h:8, r:2, c:[202,194,180] });
        p.push({ t:'line', x1:x - 4, y1:y - 30 * sc, x2:x + 3, y2:y - 8, w:2,
                 c:[140,132,120] });
      }
    }});
  }
  for (const hse of s.world.houses)
    if (inView(hse.x, hse.y, 150))
      drawables.push({ y:hse.y + 30, fn:() => drawHouse(p, hse, X(hse.x), Y(hse.y), night) });
  // Well at the plaza heart.
  if (inView(VILLAGE.x, VILLAGE.y, 120)) drawables.push({ y:VILLAGE.y + 16, fn:() => {
    const x = X(VILLAGE.x), y = Y(VILLAGE.y);
    p.push({ t:'circle', x, y:y + 6, r:30, c:[120,116,124] });
    p.push({ t:'circle', x, y:y + 4, r:23, c:[70,140,200] });
    p.push({ t:'circle', x:x - 6, y:y, r:7, c:[150,210,245,0.8] });
    p.push({ t:'line', x1:x - 26, y1:y + 4, x2:x - 26, y2:y - 38, w:5, c:[116,80,50] });
    p.push({ t:'line', x1:x + 26, y1:y + 4, x2:x + 26, y2:y - 38, w:5, c:[116,80,50] });
    p.push({ t:'poly', pts:[[x - 36, y - 36],[x + 36, y - 36],[x, y - 58]],
             c:[170,80,70] });
  }});
  // Watchtower.
  if (inView(s.world.tower.x, s.world.tower.y, 170))
    drawables.push({ y:s.world.tower.y + 40, fn:() => {
      const x = X(s.world.tower.x), y = Y(s.world.tower.y);
      p.push({ t:'poly', pts:[[x - 34, y + 44],[x - 22, y - 66],[x + 22, y - 66],
                              [x + 34, y + 44]], c:[196,188,176] });
      p.push({ t:'rrect', x:x - 40, y:y - 84, w:80, h:22, r:4, c:[150,104,66] });
      p.push({ t:'poly', pts:[[x - 48, y - 82],[x + 48, y - 82],[x, y - 122]],
               c:[110,80,150] });
      p.push({ t:'rect', x:x - 8, y:y - 40, w:16, h:24, c:night ? [255,206,110] : [90,110,140] });
      p.push({ t:'line', x1:x, y1:y - 122, x2:x, y2:y - 146, w:3, c:[90,70,50] });
      const wave = Math.sin(s.time * 5) * 4;
      p.push({ t:'poly', pts:[[x, y - 146],[x + 30, y - 140 + wave],[x, y - 132]],
               c:[230,90,90] });
    }});
  // Shrine braziers + summit altar.
  for (const b of s.world.braziers) {
    if (!inView(b.x, b.y, 160)) continue;
    drawables.push({ y:b.y + 14, fn:() => {
      const x = X(b.x), y = Y(b.y);
      p.push({ t:'circle', x, y:y + 12, r:44, c:[206,196,178,0.55] });
      for (let i = 0; i < 6; i++) {
        const a = i / 6 * TAU;
        p.push({ t:'rrect', x:x + Math.cos(a) * 40 - 5, y:y + Math.sin(a) * 26 - 16,
                 w:10, h:20, r:3, c:[178,170,158] });
      }
      p.push({ t:'poly', pts:[[x - 18, y - 12],[x + 18, y - 12],[x + 9, y + 12],
                              [x - 9, y + 12]], c:[96,92,104] });
      p.push({ t:'rrect', x:x - 21, y:y - 19, w:42, h:9, r:4, c:[70,66,80] });
      if (b.lit) {
        const fl = Math.sin(s.time * 11 + b.x) * 3;
        p.push({ t:'circle', x, y:y - 30, r:26, c:[255,170,80,0.30] });
        p.push({ t:'poly', pts:[[x - 12, y - 18],[x + 12, y - 18],[x + fl, y - 52]],
                 c:[255,140,60] });
        p.push({ t:'poly', pts:[[x - 7, y - 18],[x + 7, y - 18],[x + fl * 0.6, y - 40]],
                 c:[255,214,120] });
      } else {
        p.push({ t:'circle', x, y:y - 16, r:8, c:[90,88,96] });
        const bob = Math.sin(s.time * 3) * 4;
        drawTextC(p, 'E', x, y - 66 + bob, 2, [255,240,200]);
      }
    }});
  }
  if (inView(SUMMIT.x, SUMMIT.y, 200)) drawables.push({ y:SUMMIT.y + 16, fn:() => {
    const x = X(SUMMIT.x), y = Y(SUMMIT.y);
    p.push({ t:'circle', x, y:y + 14, r:58, c:[226,232,244,0.7] });
    p.push({ t:'rrect', x:x - 30, y:y - 8, w:60, h:22, r:5, c:[206,210,224] });
    p.push({ t:'rrect', x:x - 22, y:y - 24, w:44, h:18, r:4, c:[222,226,238] });
    const glow = 0.5 + 0.3 * Math.sin(s.time * 2.4);
    p.push({ t:'circle', x, y:y - 52, r:30, c:[255,224,150, 0.35 * glow + 0.15] });
    p.push({ t:'poly', pts:[[x, y - 84],[x + 13, y - 52],[x, y - 30],[x - 13, y - 52]],
             c:[255,214,110] });
    p.push({ t:'poly', pts:[[x, y - 84],[x + 13, y - 52],[x, y - 52]], c:[255,240,190] });
  }});
  // Pickups.
  for (const q of s.world.pickups) {
    if (q.taken || !inView(q.x, q.y, 70)) continue;
    drawables.push({ y:q.y, fn:() => {
      const x = X(q.x), bob = Math.sin(s.time * 3.2 + q.v * 20) * 3;
      const y = Y(q.y) + bob;
      p.push({ t:'circle', x, y:Y(q.y) + 9, r:10, c:[26,44,34,0.25] });
      if (q.kind === 'herb') {
        for (let i = -1; i <= 1; i++)
          p.push({ t:'line', x1:x, y1:y + 6, x2:x + i * 8, y2:y - 12, w:3,
                   c:[90,200,130] });
        p.push({ t:'circle', x, y:y - 14, r:5.5, c:[190,255,215] });
        p.push({ t:'circle', x, y:y - 14, r:11, c:[150,255,200,0.28] });
      } else if (q.kind === 'shard') {
        p.push({ t:'circle', x, y:y - 12, r:17, c:[255,214,110,0.30] });
        p.push({ t:'poly', pts:[[x, y - 30],[x + 9, y - 12],[x, y + 4],[x - 9, y - 12]],
                 c:[255,206,92] });
        p.push({ t:'poly', pts:[[x, y - 30],[x + 9, y - 12],[x, y - 12]],
                 c:[255,242,196] });
      } else if (q.kind === 'heart') {
        p.push({ t:'circle', x:x - 5, y:y - 12, r:6.5, c:[244,110,150] });
        p.push({ t:'circle', x:x + 5, y:y - 12, r:6.5, c:[244,110,150] });
        p.push({ t:'poly', pts:[[x - 11, y - 10],[x + 11, y - 10],[x, y + 6]],
                 c:[244,110,150] });
      } else {
        p.push({ t:'circle', x, y:y - 8, r:7, c:[255,206,80] });
        p.push({ t:'circle', x, y:y - 8, r:4.4, c:[255,232,150] });
      }
    }});
  }
  for (const v of s.villagers) {
    if (!inView(v.x, v.y, 80)) continue;
    drawables.push({ y:v.y + 14, fn:() => {
      drawFigure(p, X(v.x), Y(v.y), v.dir, v.step, v.coat, [242,200,164],
                 [90,64,44], v.role === 'elder' ? { hat:[122,72,150] } : {});
      if (s.phase === 'play' && dist(s.player.x, s.player.y, v.x, v.y) < 150)
        drawTextC(p, v.name, X(v.x), Y(v.y) - 66, 1.6, [255,248,230]);
    }});
  }
  for (const c of s.creatures) {
    if (c.dead || !inView(c.x, c.y, 90)) continue;
    drawables.push({ y:c.y + 10, fn:() => drawCreature(p, c, X(c.x), Y(c.y), s.time) });
  }
  // The hero.
  if (s.phase !== 'title') drawables.push({ y:s.player.y + 15, fn:() => {
    const pl = s.player, x = X(pl.x), y = Y(pl.y);
    const coat = pl.hurt > 0 && Math.floor(s.time * 14) % 2 ? [255,150,150] : [46,140,150];
    drawFigure(p, x, y, pl.dir, pl.moving ? pl.step : 0, coat, [246,206,170],
               [70,48,34], { scarf:[240,180,70], legs:[64,58,84] });
    // Sword: resting at the hip, arcing wide mid-swing.
    const bob = Math.abs(Math.sin(pl.step)) * 2.4;
    if (pl.swing > 0) {
      const t = 1 - pl.swing / 0.22;
      const a0 = pl.face - 1.5 + t * 2.6;
      p.push({ t:'poly', pts:[[x, y - 12],
        [x + Math.cos(pl.face - 1.5) * 66, y - 12 + Math.sin(pl.face - 1.5) * 66],
        [x + Math.cos(a0) * 66, y - 12 + Math.sin(a0) * 66]],
        c:[220,240,255,0.35] });
      p.push({ t:'line', x1:x, y1:y - 12 - bob,
               x2:x + Math.cos(a0) * 44, y2:y - 12 - bob + Math.sin(a0) * 44,
               w:4.5, c:[228,238,248] });
    } else {
      p.push({ t:'line', x1:x + pl.dir * 10, y1:y - 6 - bob,
               x2:x + pl.dir * 24, y2:y + 10 - bob, w:4, c:[210,222,236] });
    }
    p.push({ t:'rrect', x:x - pl.dir * 15 - 5, y:y - 17 - bob, w:11, h:15, r:4,
             c:[150,104,66] });   // pack
  }});
  drawables.sort((a, b) => a.y - b.y);
  for (const d of drawables) d.fn();

  // Birds, fireflies, particles, floaters.
  for (const b of s.birds) {
    if (!inView(b.x, b.y, 60)) continue;
    const x = X(b.x), y = Y(b.y), flap = Math.sin(b.flap) * 6;
    p.push({ t:'line', x1:x - 11, y1:y - flap, x2:x, y2:y, w:3, c:[52,58,78,0.85] });
    p.push({ t:'line', x1:x, y1:y, x2:x + 11, y2:y - flap, w:3, c:[52,58,78,0.85] });
  }
  if (night) for (const f of s.fireflies) {
    if (!inView(f.x, f.y, 40)) continue;
    const tw = 0.35 + 0.6 * Math.abs(Math.sin(s.time * 1.8 + f.ph));
    p.push({ t:'circle', x:X(f.x) + Math.sin(s.time + f.ph) * 14,
             y:Y(f.y) + Math.cos(s.time * 0.8 + f.ph) * 10, r:2.6,
             c:[255,240,150, tw] });
  }
  for (const q of s.particles)
    p.push({ t:'circle', x:X(q.x), y:Y(q.y), r:q.r * (1 - q.t / q.life),
             c:[...q.c.slice(0, 3), 1 - q.t / q.life] });
  for (const f of s.floaters)
    drawTextC(p, f.text, X(f.x), Y(f.y), 2,
              [...f.c.slice(0, 3), clamp(1.7 - f.t, 0, 1)]);

  // Hour tint + rain.
  const tint = skyTint(s.dayT);
  if (tint) p.push({ t:'rect', x:0, y:0, w:W, h:H, c:tint });
  if (s.weather === 'rain') {
    p.push({ t:'rect', x:0, y:0, w:W, h:H, c:[70,90,130,0.16] });
    const rng = mulberry(Math.floor(s.time * 24));
    for (let i = 0; i < 130; i++) {
      const rx = rng() * W, ry = rng() * H;
      p.push({ t:'line', x1:rx, y1:ry, x2:rx - 4, y2:ry + 13, w:1.6,
               c:[190,220,250,0.5] });
    }
  }
  drawHud(s, p, X, Y);
  return p;
}

function panel(p, x, y, w, h) {
  p.push({ t:'rrect', x:x + 3, y:y + 4, w, h, r:10, c:[10,16,26,0.35] });
  p.push({ t:'rrect', x, y, w, h, r:10, c:[22,34,48,0.82] });
  p.push({ t:'rrect', x, y, w, h:3, r:2, c:[255,206,110,0.75] });
}
function fmtTime(sec) {
  const m = Math.floor(sec / 60), ss = Math.floor(sec % 60);
  return m + ':' + (ss < 10 ? '0' : '') + ss;
}
function drawHud(s, p, X, Y) {
  const pl = s.player;
  if (s.phase === 'title') {
    p.push({ t:'grad', x:0, y:0, w:W, h:H, c1:[16,26,52,0.30], c2:[10,18,36,0.62] });
    drawTextC(p, 'AURELIA WILDS', W / 2 + 3, 96, 9, [20,30,50,0.55]);
    drawTextC(p, 'AURELIA WILDS', W / 2, 92, 9, [255,226,150]);
    drawTextC(p, 'LIGHT THE THREE SHRINES. CLIMB THE SUMMIT.', W / 2, 162, 2.6,
              [220,238,255]);
    drawTextC(p, 'SEVEN BIOMES - A LIVING VILLAGE - WOLVES AT DUSK', W / 2, 190, 2,
              [170,205,235]);
    const pulse = 0.65 + 0.35 * Math.sin(s.time * 3.4);
    drawTextC(p, 'PRESS ENTER OR TAP TO BEGIN', W / 2, 428, 3,
              [255,240,200, pulse]);
    drawTextC(p, 'WASD MOVE - SHIFT SPRINT - SPACE SWORD - E TALK', W / 2, 472, 2,
              [200,220,245]);
    drawTextC(p, 'B BOT DEMO - P PAUSE - M SOUND', W / 2, 496, 2, [160,190,220]);
    return;
  }
  // Hearts + stamina + purse.
  panel(p, 16, 14, 252, 74);
  for (let i = 0; i < 5; i++) {           // five hearts, two HP each
    const hx = 36 + i * 24, hy = 34;
    const c = pl.hp > i * 2 ? [244,110,150] : [84,92,112];
    p.push({ t:'circle', x:hx - 4, y:hy, r:5.5, c });
    p.push({ t:'circle', x:hx + 4, y:hy, r:5.5, c });
    p.push({ t:'poly', pts:[[hx - 9, hy + 2],[hx + 9, hy + 2],[hx, hy + 14]], c });
  }
  p.push({ t:'rrect', x:28, y:58, w:150, h:9, r:4, c:[52,64,84] });
  p.push({ t:'rrect', x:28, y:58, w:150 * pl.stamina / 100, h:9, r:4,
           c: pl.stamina > 25 ? [140,230,150] : [250,180,90] });
  drawText(p, 'HP', 186, 28, 2, [255,200,215]);
  drawText(p, Math.ceil(pl.hp) + '/' + pl.maxHp, 222, 28, 2, [255,240,245]);
  drawText(p, 'COINS ' + s.coins, 188, 54, 1.8, [255,226,150]);
  // Quest tracker.
  const q = questDef(s);
  panel(p, 16, 98, 330, 66);
  drawText(p, 'QUEST ' + (Math.min(s.quest, 5) + 1) + '/6', 30, 108, 1.8,
           [255,206,110]);
  drawText(p, q.title, 30, 126, 2.2, [245,250,255]);
  const prog = q.need ? '  ' + Math.min(s.questCount, q.need) + '/' + q.need : '';
  drawText(p, q.hint + prog, 30, 146, 1.6, [175,205,235]);
  // Objective arrow at the screen edge when the marker is off-view.
  const o = objective(s);
  const ox = X(o.x), oy = Y(o.y);
  if (ox < 30 || ox > W - 30 || oy < 30 || oy > H - 30) {
    const a = Math.atan2(oy - H / 2, ox - W / 2);
    const ax = W / 2 + Math.cos(a) * (W / 2 - 56);
    const ay = H / 2 + Math.sin(a) * (H / 2 - 56);
    p.push({ t:'circle', x:ax, y:ay, r:17, c:[22,34,48,0.85] });
    p.push({ t:'poly', pts:[
      [ax + Math.cos(a) * 12, ay + Math.sin(a) * 12],
      [ax + Math.cos(a + 2.5) * 10, ay + Math.sin(a + 2.5) * 10],
      [ax + Math.cos(a - 2.5) * 10, ay + Math.sin(a - 2.5) * 10]],
      c:[255,214,110] });
    drawTextC(p, Math.round(dist(pl.x, pl.y, o.x, o.y) / 10) + 'M', ax, ay + 22,
              1.6, [255,240,200]);
  } else {
    const bob = Math.sin(s.time * 4) * 5;
    p.push({ t:'poly', pts:[[ox - 9, oy - 64 + bob],[ox + 9, oy - 64 + bob],
                            [ox, oy - 48 + bob]], c:[255,214,110] });
  }
  // Minimap: the whole world, biomes, shrines, hero, objective.
  const mw = 176, mh = 132, mx = W - mw - 16, my = 14;
  panel(p, mx - 6, my - 6, mw + 12, mh + 30);
  for (let ty = 0; ty < ROWS; ty += 2)
    for (let tx = 0; tx < COLS; tx += 2) {
      const b = s.world.tiles[ty * COLS + tx];
      p.push({ t:'rect', x:mx + tx / COLS * mw, y:my + ty / ROWS * mh,
               w:mw / COLS * 2 + 0.6, h:mh / ROWS * 2 + 0.6,
               c:shade(TILE_COLORS[b], 0.96) });
    }
  const dot = (wx, wy, r, c) => p.push({ t:'circle',
    x:mx + wx / WORLD_W * mw, y:my + wy / WORLD_H * mh, r, c });
  for (const b of s.world.braziers) dot(b.x, b.y, 3.4, b.lit ? [255,170,80] : [240,240,240]);
  dot(SUMMIT.x, SUMMIT.y, 3.6, [255,255,255]);
  dot(VILLAGE.x, VILLAGE.y, 3.2, [255,220,160]);
  const pulse = 3.6 + Math.sin(s.time * 5) * 1.1;
  dot(o.x, o.y, pulse, [255,214,110]);
  dot(pl.x, pl.y, 3.8, [255,255,255]);
  dot(pl.x, pl.y, 2.4, [46,180,200]);
  const hour = Math.floor(s.dayT * 24), min = Math.floor((s.dayT * 24 % 1) * 60);
  const clock = (hour < 10 ? '0' : '') + hour + ':' + (min < 10 ? '0' : '') + min;
  drawText(p, clock + (s.weather === 'rain' ? ' RAIN' : ''), mx + 2, my + mh + 8,
           1.8, [220,238,255]);
  drawText(p, 'SHARDS ' + s.shards + '/12', mx + 92, my + mh + 8, 1.8,
           [255,226,150]);
  // Compass + biome.
  drawTextC(p, 'N', W / 2, 16, 2.4, [255,240,200]);
  p.push({ t:'poly', pts:[[W / 2 - 6, 44],[W / 2 + 6, 44],[W / 2, 32]],
           c:[255,214,110] });
  drawTextC(p, BIOME_NAME[biomeAt(s, pl.x, pl.y)], W / 2, H - 34, 2,
            [235,245,255,0.92]);
  if (s.bot) drawTextC(p, 'BOT DEMO - PRESS B TO TAKE OVER', W / 2, 52, 2,
                       [160,240,200]);
  if (s.paused) {
    p.push({ t:'rect', x:0, y:0, w:W, h:H, c:[10,16,30,0.55] });
    drawTextC(p, 'PAUSED', W / 2, H / 2 - 30, 6, [255,240,200]);
    drawTextC(p, 'PRESS P TO KEEP EXPLORING', W / 2, H / 2 + 26, 2.2,
              [210,230,250]);
  }
  if (s.dialogue) {
    panel(p, 180, H - 118, W - 360, 76);
    drawText(p, s.dialogue.name, 204, H - 104, 2.2, [255,206,110]);
    // Word-wrap the line to the panel.
    const words = s.dialogue.text.split(' ');
    let line = '', ly = H - 78;
    for (const w of words) {
      if (textWidth(line + w, 2) > W - 420) {
        drawText(p, line.trim(), 204, ly, 2, [245,250,255]);
        ly += 20; line = '';
      }
      line += w + ' ';
    }
    drawText(p, line.trim(), 204, ly, 2, [245,250,255]);
  } else if (s.toastT > 0) {
    const tw = textWidth(s.toast, 2.2) + 44;
    panel(p, W / 2 - tw / 2, H - 92, tw, 42);
    drawTextC(p, s.toast, W / 2, H - 80, 2.2, [255,240,205]);
  }
  if (s.bannerT > 0 && s.phase !== 'won') {
    const a = clamp(Math.min(s.bannerT, 3.4 - s.bannerT + 0.4), 0, 1);
    drawTextC(p, s.banner, W / 2 + 2, 150, 5.4, [16,24,40, 0.6 * a]);
    drawTextC(p, s.banner, W / 2, 147, 5.4, [255,232,170, a]);
    if (s.bannerSub)
      drawTextC(p, s.bannerSub, W / 2, 196, 2.2, [225,242,255, a]);
  }
  if (s.phase === 'won') {
    p.push({ t:'grad', x:0, y:0, w:W, h:H, c1:[20,30,60,0.42], c2:[12,20,44,0.72] });
    drawTextC(p, 'DAWN OF AURELIA', W / 2, 96, 7.4, [255,230,160]);
    drawTextC(p, 'THE THREE SHRINES BURN. THE SUMMIT SINGS.', W / 2, 158, 2.4,
              [225,242,255]);
    const st = stars(s);
    for (let i = 0; i < 3; i++) {
      const sx = W / 2 - 64 + i * 64, sy = 222;
      const c = i < st ? [255,214,110] : [90,100,124];
      p.push({ t:'poly', pts:[[sx, sy - 26],[sx + 8, sy - 8],[sx + 26, sy - 8],
        [sx + 12, sy + 3],[sx + 17, sy + 22],[sx, sy + 11],[sx - 17, sy + 22],
        [sx - 12, sy + 3],[sx - 26, sy - 8],[sx - 8, sy - 8]], c });
    }
    const rows = [
      'TIME ' + fmtTime(s.winTime) + '   SHARDS ' + s.shards + '/12',
      'COINS ' + s.coins + '   WOLVES DRIVEN OFF ' + s.wolvesDown,
      'BIOMES DISCOVERED ' + s.stats.explored.size + '/10   FALLS ' + s.deaths,
    ];
    rows.forEach((r, i) => drawTextC(p, r, W / 2, 292 + i * 32, 2.4,
                                     [240,248,255]));
    drawTextC(p, 'PRESS R TO EXPLORE A NEW SEED', W / 2, 428, 2.6,
              [255,240,200, 0.7 + 0.3 * Math.sin(s.time * 3.4)]);
  }
}

// -------------------------------------------------------------- browser
function paintPrims(ctx, prims) {
  for (const q of prims) {
    const fill = c => 'rgba(' + (c[0] | 0) + ',' + (c[1] | 0) + ',' +
                      (c[2] | 0) + ',' + (c.length > 3 ? c[3] : 1) + ')';
    if (q.t === 'rect') { ctx.fillStyle = fill(q.c); ctx.fillRect(q.x, q.y, q.w, q.h); }
    else if (q.t === 'grad') {
      const g = ctx.createLinearGradient(0, q.y, 0, q.y + q.h);
      g.addColorStop(0, fill(q.c1)); g.addColorStop(1, fill(q.c2));
      ctx.fillStyle = g; ctx.fillRect(q.x, q.y, q.w, q.h);
    } else if (q.t === 'rrect') {
      ctx.fillStyle = fill(q.c); ctx.beginPath();
      ctx.roundRect(q.x, q.y, q.w, q.h, Math.min(q.r, q.w / 2, q.h / 2)); ctx.fill();
    } else if (q.t === 'circle') {
      ctx.fillStyle = fill(q.c); ctx.beginPath();
      ctx.arc(q.x, q.y, Math.max(0.1, q.r), 0, TAU); ctx.fill();
    } else if (q.t === 'ring') {
      ctx.strokeStyle = fill(q.c); ctx.lineWidth = q.w; ctx.beginPath();
      ctx.arc(q.x, q.y, q.r, 0, TAU); ctx.stroke();
    } else if (q.t === 'line') {
      ctx.strokeStyle = fill(q.c); ctx.lineWidth = q.w; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(q.x1, q.y1); ctx.lineTo(q.x2, q.y2); ctx.stroke();
    } else if (q.t === 'poly') {
      ctx.fillStyle = fill(q.c); ctx.beginPath();
      q.pts.forEach((pt, i) => i ? ctx.lineTo(pt[0], pt[1]) : ctx.moveTo(pt[0], pt[1]));
      ctx.closePath(); ctx.fill();
    }
  }
}

function bootBrowser() {
  const canvas = document.getElementById('game');
  const status = document.getElementById('status');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  let seed = 20261224;
  let s = createGame(seed);
  const keys = {};
  const touch = { x:0, y:0, attack:false, interact:false, sprint:false };
  let audio = null, muted = false;
  function chime(freq, dur, type) {
    if (muted) return;
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      const o = audio.createOscillator(), g = audio.createGain();
      o.type = type || 'sine'; o.frequency.value = freq;
      g.gain.setValueAtTime(0.08, audio.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + dur);
      o.connect(g).connect(audio.destination);
      o.start(); o.stop(audio.currentTime + dur);
    } catch (e) { /* sound is a garnish, never a gate */ }
  }
  let lastQuest = 0, lastShards = 0;
  function frame(now) {
    const dt = Math.min(0.05, (now - (frame.last || now)) / 1000 || 0.016);
    frame.last = now;
    const input = { x:0, y:0, sprint:false, attack:false, interact:false };
    if (keys.ArrowLeft || keys.KeyA) input.x -= 1;
    if (keys.ArrowRight || keys.KeyD) input.x += 1;
    if (keys.ArrowUp || keys.KeyW) input.y -= 1;
    if (keys.ArrowDown || keys.KeyS) input.y += 1;
    input.sprint = !!(keys.ShiftLeft || keys.ShiftRight || touch.sprint);
    input.attack = !!(keys.Space || keys.KeyJ || touch.attack);
    input.interact = !!(keys.KeyE || keys.KeyF || touch.interact);
    if (touch.x || touch.y) { input.x = touch.x; input.y = touch.y; }
    update(s, input, dt);
    if (s.quest !== lastQuest) { lastQuest = s.quest; chime(880, 0.5, 'triangle'); }
    if (s.shards !== lastShards) { lastShards = s.shards; chime(1320, 0.35); }
    paintPrims(ctx, buildScene(s));
    if (status) {
      const q = questDef(s);
      status.textContent = s.phase === 'title'
        ? 'Aurelia Wilds - press Enter or tap the meadow to begin.'
        : s.phase === 'won'
          ? 'Dawn of Aurelia in ' + fmtTime(s.winTime) + ' - ' + stars(s) +
            ' stars. Press R for a new seed.'
          : q.title + (q.need ? ' ' + Math.min(s.questCount, q.need) + '/' + q.need : '') +
            ' · HP ' + Math.ceil(s.player.hp) + ' · shards ' + s.shards + '/12' +
            ' · ' + BIOME_NAME[biomeAt(s, s.player.x, s.player.y)].toLowerCase();
    }
    requestAnimationFrame(frame);
  }
  window.addEventListener('keydown', e => {
    if (['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space'].includes(e.code))
      e.preventDefault();
    keys[e.code] = true;
    if (e.code === 'Enter' && s.phase === 'title') { startGame(s); chime(660, 0.4, 'triangle'); }
    if (e.code === 'KeyB') { s.bot = !s.bot; if (s.phase === 'title') startGame(s); }
    if (e.code === 'KeyP') s.paused = !s.paused;
    if (e.code === 'KeyM') muted = !muted;
    if (e.code === 'KeyR' && s.phase === 'won') {
      seed += 1; s = createGame(seed); startGame(s);
      lastQuest = 0; lastShards = 0;
    }
  });
  window.addEventListener('keyup', e => { keys[e.code] = false; });
  canvas.addEventListener('pointerdown', () => {
    if (s.phase === 'title') { startGame(s); chime(660, 0.4, 'triangle'); }
  });
  // Touch: left half is a floating joystick, buttons on the right.
  const bind = (id, prop) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('pointerdown', e => { e.preventDefault(); touch[prop] = true;
      if (s.phase === 'title') startGame(s); });
    el.addEventListener('pointerup', () => { touch[prop] = false; });
    el.addEventListener('pointerleave', () => { touch[prop] = false; });
  };
  bind('btn-sword', 'attack'); bind('btn-talk', 'interact'); bind('btn-run', 'sprint');
  const joy = document.getElementById('joy');
  if (joy) {
    let joyId = null;
    joy.addEventListener('pointerdown', e => { joyId = e.pointerId;
      if (s.phase === 'title') startGame(s); });
    joy.addEventListener('pointermove', e => {
      if (e.pointerId !== joyId) return;
      const r = joy.getBoundingClientRect();
      touch.x = clamp((e.clientX - (r.left + r.width / 2)) / (r.width / 2), -1, 1);
      touch.y = clamp((e.clientY - (r.top + r.height / 2)) / (r.height / 2), -1, 1);
    });
    const end = () => { joyId = null; touch.x = 0; touch.y = 0; };
    joy.addEventListener('pointerup', end);
    joy.addEventListener('pointercancel', end);
  }
  requestAnimationFrame(frame);
}
if (typeof document !== 'undefined') {
  if (document.readyState === 'loading')
    document.addEventListener('DOMContentLoaded', bootBrowser);
  else bootBrowser();
}

return { W, H, WORLD_W, WORLD_H, TILE, COLS, ROWS, DAY_LEN, BIOME, BIOME_NAME,
         VILLAGE, SUMMIT, LAKE, SHRINES, QUESTS, VILLAGERS, GLYPH,
         createGame, startGame, update, buildScene, botInput, objective, findPath,
         questDef, interact, swingSword, winGame, stars, daylight, skyTint,
         biomeAt, fmtTime, textWidth, generateWorld, NO_INPUT };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = AureliaWilds;
