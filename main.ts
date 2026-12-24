// Aurelia Wilds — headless front door.
//   node main.ts              bot hero plays the whole quest chain,
//                             then hands in the dossier
//   node main.ts --serve [p]  serve the browser game (default :8081)
//   node main.ts --shots dir  write only the four screenshots to dir
// Node stdlib only. Screenshots are software renders of the game's
// own buildScene() primitives from real simulated states — the title
// over the dawn village, moonherb gathering in the meadows, a dusk
// wolf fight by a lit shrine, and the Dawn of Aurelia on the summit —
// so they show the real game, not mock art.
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import { buildDossier } from './vendor/makefun-game.ts';

const require = createRequire(import.meta.url);
const G = require('./game/game.js');
const here = dirname(fileURLToPath(import.meta.url));
const args: string[] = process.argv.slice(2);
const argValue = (flag: string): string | null => {
  const i = args.indexOf(flag);
  return i >= 0 && args[i + 1] ? args[i + 1] : null;
};
const STEP = 1 / 60;
function simulate(s: any, seconds: number): void {
  for (let i = 0; i < Math.round(seconds / STEP); i++)
    G.update(s, G.NO_INPUT, STEP);
}
function botRun(seed = 20261224): any {
  const s = G.createGame(seed);
  G.startGame(s);
  s.bot = true;                    // the bot hero plays the story
  return s;
}
function clone(s: any): any {
  return JSON.parse(JSON.stringify(s, (k, v) =>
    v instanceof Set ? [...v] : k === 'rng' ? undefined : v));
}
function revive(raw: any): any {
  // Rebuild a renderable state from a JSON snapshot: the world is
  // regenerated from the seed and the snapshot's dynamic fields are
  // laid over it, so screenshots stay honest simulated states.
  const s = G.createGame(raw.seed);
  const keepWorld = s.world;
  Object.assign(s, raw);
  s.world = keepWorld;
  s.world.braziers.forEach((b: any, i: number) => { b.lit = raw.world.braziers[i].lit; });
  s.world.pickups.forEach((q: any, i: number) => { q.taken = raw.world.pickups[i].taken; });
  s.stats.explored = new Set(raw.stats.explored);
  s.rng = Math.random;
  return s;
}

function narrate(): void {
  const s = botRun();
  console.log('🌄  AURELIA WILDS — bot hero quest report\n');
  console.log('  World ' + G.WORLD_W + 'x' + G.WORLD_H + ', ' +
    s.world.decor.length + ' decor, ' + s.creatures.length + ' creatures, ' +
    s.villagers.length + ' villagers, ' + s.world.pickups.length + ' pickups.');
  let lastQuest = -1, guard = 0;
  while (s.phase !== 'won' && guard++ < 60 * 1200) {
    G.update(s, G.NO_INPUT, STEP);
    if (s.quest !== lastQuest) {
      lastQuest = s.quest;
      const q = G.questDef(s);
      console.log('  [' + G.fmtTime(s.time) + '] Quest ' +
        (Math.min(s.quest, 5) + 1) + '/6: ' + q.title +
        ' — HP ' + Math.ceil(s.player.hp) + ', shards ' + s.shards + '/12');
    }
  }
  console.log('\n— Dawn of Aurelia in ' + G.fmtTime(s.winTime) + ' (' +
    G.stars(s) + ' stars): herbs ' + s.herbs + ', shards ' + s.shards +
    '/12, wolves driven off ' + s.wolvesDown + ', coins ' + s.coins +
    ', biomes discovered ' + s.stats.explored.size + '/10, falls ' +
    s.deaths + ', sword swings ' + s.stats.swings + ' (' + s.stats.hits +
    ' hits), villagers greeted ' + s.stats.talked + ' times.');
}

// ------------------------------------------------------- PNG rasteriser
type RGBA = number[];
const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();
function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
function renderPng(prims: any[]): Buffer {
  const W = G.W, H = G.H;
  const px = new Uint8ClampedArray(W * H * 3);
  const blend = (x: number, y: number, c: RGBA) => {
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const a = c.length > 3 ? c[3] : 1, i = (y * W + x) * 3;
    px[i] = c[0] * a + px[i] * (1 - a);
    px[i + 1] = c[1] * a + px[i + 1] * (1 - a);
    px[i + 2] = c[2] * a + px[i + 2] * (1 - a);
  };
  const span = (y: number, x0: number, x1: number, c: RGBA) => {
    if (y < 0 || y >= H) return;
    for (let x = Math.max(0, Math.floor(x0)); x <= Math.min(W - 1, Math.ceil(x1)); x++)
      blend(x, y, c);
  };
  const segDist = (x: number, y: number, x1: number, y1: number,
                   x2: number, y2: number) => {
    const dx = x2 - x1, dy = y2 - y1, len2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / len2));
    return Math.hypot(x - (x1 + t * dx), y - (y1 + t * dy));
  };
  for (const q of prims) {
    if (q.t === 'rect') {
      for (let y = Math.floor(q.y); y < q.y + q.h; y++) span(y, q.x, q.x + q.w - 1, q.c);
    } else if (q.t === 'grad') {
      for (let y = Math.floor(q.y); y < q.y + q.h; y++) {
        const t = Math.max(0, Math.min(1, (y - q.y) / q.h));
        const c = [0, 1, 2].map(i => q.c1[i] + (q.c2[i] - q.c1[i]) * t);
        if (q.c1.length > 3 || q.c2.length > 3)
          c.push((q.c1[3] ?? 1) + ((q.c2[3] ?? 1) - (q.c1[3] ?? 1)) * t);
        span(y, q.x, q.x + q.w - 1, c);
      }
    } else if (q.t === 'rrect') {
      for (let y = Math.floor(q.y); y <= Math.ceil(q.y + q.h); y++) {
        const cy = Math.max(q.y + q.r, Math.min(q.y + q.h - q.r, y + 0.5));
        const dy = Math.abs(y + 0.5 - cy);
        if (dy > q.r) continue;
        const inset = q.r - Math.sqrt(Math.max(0, q.r * q.r - dy * dy));
        span(y, q.x + inset, q.x + q.w - inset, q.c);
      }
    } else if (q.t === 'circle' || q.t === 'ring') {
      const outer = q.t === 'ring' ? q.r + q.w / 2 : q.r;
      const inner = q.t === 'ring' ? Math.max(0, q.r - q.w / 2) : 0;
      for (let y = Math.floor(q.y - outer); y <= Math.ceil(q.y + outer); y++) {
        const dy = y + 0.5 - q.y;
        if (Math.abs(dy) > outer) continue;
        const xo = Math.sqrt(outer * outer - dy * dy);
        if (inner > 0 && Math.abs(dy) < inner) {
          const xi = Math.sqrt(inner * inner - dy * dy);
          span(y, q.x - xo, q.x - xi, q.c);
          span(y, q.x + xi, q.x + xo, q.c);
        } else span(y, q.x - xo, q.x + xo, q.c);
      }
    } else if (q.t === 'line') {
      const x0 = Math.min(q.x1, q.x2) - q.w, x1 = Math.max(q.x1, q.x2) + q.w;
      const y0 = Math.min(q.y1, q.y2) - q.w, y1 = Math.max(q.y1, q.y2) + q.w;
      for (let y = Math.floor(y0); y <= Math.ceil(y1); y++)
        for (let x = Math.floor(x0); x <= Math.ceil(x1); x++)
          if (segDist(x + 0.5, y + 0.5, q.x1, q.y1, q.x2, q.y2) <= q.w / 2)
            blend(x, y, q.c);
    } else if (q.t === 'poly') {
      const ys = q.pts.map((pt: number[]) => pt[1]);
      for (let y = Math.floor(Math.min(...ys)); y <= Math.ceil(Math.max(...ys)); y++) {
        const hits: number[] = [];
        for (let i = 0, j = q.pts.length - 1; i < q.pts.length; j = i++) {
          const [xi, yi] = q.pts[i], [xj, yj] = q.pts[j];
          if ((yi > y + 0.5) !== (yj > y + 0.5))
            hits.push(xi + (y + 0.5 - yi) / (yj - yi) * (xj - xi));
        }
        hits.sort((a, b) => a - b);
        for (let i = 0; i + 1 < hits.length; i += 2) span(y, hits[i], hits[i + 1], q.c);
      }
    }
  }
  const raw = Buffer.alloc(H * (1 + W * 3));
  for (let y = 0; y < H; y++)
    Buffer.from(px.buffer, y * W * 3, W * 3).copy(raw, y * (1 + W * 3) + 1);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr), pngChunk('IDAT', deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

// ------------------------------------------------------------- screenshots
// Four real states from one bot playthrough, snapshotted as they
// happen: the dawn title over the village, midday moonherb gathering
// with the quest tracker up, a dusk wolf fight beside a lit shrine
// (the clock is wound to dusk for that leg, as a player waiting for
// evening would see), and the Dawn of Aurelia verdict on the summit.
function screenshots(): { name: string; png: Buffer }[] {
  const title = G.createGame(20261224);
  title.dayT = 0.30;                       // first light
  simulate(title, 6);                      // villagers up and wandering

  const s = botRun();
  let meadow: any = null, dusk: any = null, guard = 0;
  while (s.phase !== 'won' && guard++ < 60 * 1200) {
    G.update(s, G.NO_INPUT, STEP);
    if (!meadow && s.quest === 1 && s.herbs >= 3 && s.bannerT <= 0) {
      s.dayT = 0.5;                       // high noon in the meadows
      meadow = clone(s);
    }
    if (meadow && !dusk && s.quest === 3) {
      s.dayT = 0.76;                      // dusk: the pack is bold
      const wolfNear = s.creatures.some((c: any) => c.kind === 'wolf' &&
        !c.dead && Math.hypot(c.x - s.player.x, c.y - s.player.y) < 200);
      if (wolfNear && s.player.swing > 0 && s.bannerT <= 0) dusk = clone(s);
    }
  }
  if (!meadow) meadow = clone(s);
  if (!dusk) { s.dayT = 0.76; dusk = clone(s); }
  simulate(s, 0.8);                        // confetti bursts in the air
  const shots: [string, any][] = [
    ['01-dawn-title-village.png', title],
    ['02-moonherb-meadows.png', revive(meadow)],
    ['03-dusk-wolf-shrine.png', revive(dusk)],
    ['04-dawn-of-aurelia.png', s],
  ];
  return shots.map(([name, state]) => ({
    name, png: renderPng(G.buildScene(state)),
  }));
}

// --------------------------------------------------------- dossier hand-in
function writeOutput(): void {
  const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  mkdirSync(join(out, 'game'), { recursive: true });
  mkdirSync(join(out, 'screenshots'), { recursive: true });
  copyFileSync(join(here, 'game', 'index.html'), join(out, 'game', 'index.html'));
  copyFileSync(join(here, 'game', 'game.js'), join(out, 'game', 'game.js'));
  for (const shot of screenshots())
    writeFileSync(join(out, 'screenshots', shot.name), shot.png);
  const dossier = buildDossier(out, {
    text_max_bytes: 163840,
    screenshots: { max: 4, max_bytes: 262144 },
    game_max_files: 993,
    game_max_bytes: 50331648,
    game_path_max_bytes: 1000,
  });
  writeFileSync(join(out, 'dossier.json'), dossier);
  console.log('dossier: wrote ' + join(out, 'dossier.json') + ' (' +
    dossier.length + ' bytes, game/ + 4 screenshots)');
}

function serve(port: number): void {
  const types: Record<string, string> = {
    '.html': 'text/html', '.js': 'text/javascript',
  };
  createServer(async (req, res) => {
    const path = (req.url || '/').split('?')[0];
    const file = path === '/' ? 'game/index.html' : 'game' + path;
    try {
      const body = await readFile(join(here, file));
      const ext = file.slice(file.lastIndexOf('.'));
      res.writeHead(200, { 'content-type': types[ext] || 'text/plain' });
      res.end(body);
    } catch {
      res.writeHead(404); res.end('not found');
    }
  }).listen(port, () =>
    console.log('Aurelia Wilds at http://localhost:' + port + '/'));
}

if (args.includes('--serve')) {
  const p = Number(argValue('--serve'));
  serve(Number.isFinite(p) && p > 0 ? p : 8081);
} else if (args.includes('--shots')) {
  const dir = argValue('--shots') || '/tmp/aurelia-shots';
  mkdirSync(dir, { recursive: true });
  for (const shot of screenshots()) {
    writeFileSync(join(dir, shot.name), shot.png);
    console.log('shot: ' + join(dir, shot.name) + ' (' + shot.png.length + ' bytes)');
  }
} else {
  narrate();
  writeOutput();
}
