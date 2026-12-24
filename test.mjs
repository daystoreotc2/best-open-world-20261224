// Aurelia Wilds — invariant tests. node test.mjs, exit 0.
// World generation, movement, quests, combat, creature AI, the day
// cycle and the full bot playthrough are exercised through the same
// update() API the browser uses.
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const G = require('./game/game.js');

let passed = 0, failed = 0;
function check(name, cond) {
  if (cond) { passed++; console.log('  ok   ' + name); }
  else { failed++; console.log('  FAIL ' + name); }
}
const STEP = 1 / 60;
function sim(s, seconds, input) {
  for (let i = 0; i < Math.round(seconds / STEP); i++)
    G.update(s, input || G.NO_INPUT, STEP);
  return s;
}
function play(seed) {
  const s = G.createGame(seed);
  G.startGame(s);
  return s;
}

console.log('— world generation');
{
  const a = G.generateWorld(20261224), b = G.generateWorld(20261224);
  const c = G.generateWorld(7);
  check('same seed, same tiles',
    a.tiles.every((t, i) => t === b.tiles[i]));
  check('different seed, different wilds',
    a.tiles.some((t, i) => t !== c.tiles[i]));
  const counts = {};
  for (const t of a.tiles) counts[t] = (counts[t] || 0) + 1;
  check('all ten tile kinds present',
    Object.keys(counts).length === 10);
  check('lake is real water', counts[G.BIOME.WATER] > 150);
  check('summit snow exists', counts[G.BIOME.SNOW] > 40);
  check('desert exists', counts[G.BIOME.DESERT] > 80);
  check('paths carved', counts[G.BIOME.PATH] > 200);
  check('village plaza at the well',
    a.tileAt(G.VILLAGE.x, G.VILLAGE.y) === G.BIOME.PLAZA);
  check('nine houses', a.houses.length === 9);
  check('three shrines', a.braziers.length === 3);
  check('decor is plentiful', a.decor.length > 900);
  check('twelve sun shards hidden',
    a.pickups.filter(q => q.kind === 'shard').length === 12);
  check('nine moonherb plants',
    a.pickups.filter(q => q.kind === 'herb').length === 9);
  check('no pickup stranded in water',
    a.pickups.every(q => a.walkable(q.x, q.y)));
  check('summit altar reachable on foot',
    G.findPath(play(20261224), G.VILLAGE.x, G.VILLAGE.y,
               G.SUMMIT.x, G.SUMMIT.y).length > 40);
  check('every shrine reachable on foot',
    G.SHRINES.every(sh => G.findPath(play(20261224), G.VILLAGE.x,
      G.VILLAGE.y, sh.x, sh.y).length > 10));
}

console.log('— movement and collision');
{
  const s = play(20261224);
  const x0 = s.player.x;
  sim(s, 1, { x: 1, y: 0 });
  check('hero walks east', s.player.x > x0 + 120);
  check('walking faces east', s.player.dir === 1);
  const sWalk = play(20261224), s2 = play(20261224);
  sim(sWalk, 2, { x: 0, y: -1 });
  sim(s2, 2, { x: 0, y: -1, sprint: true });
  check('sprint is faster and drains stamina',
    s2.player.y < sWalk.player.y - 60 && s2.player.stamina < 60);
  const s3 = play(20261224);
  s3.player.x = G.LAKE.x; s3.player.y = G.LAKE.y - 320;
  sim(s3, 3, { x: 0, y: 1 });
  check('hero cannot walk into the lake',
    s3.world.tileAt(s3.player.x, s3.player.y) !== G.BIOME.WATER);
  const s4 = play(20261224);
  sim(s4, 20, { x: -1, y: -1, sprint: true });
  check('hero stays inside the world',
    s4.player.x >= 34 && s4.player.y >= 34 &&
    s4.player.x <= G.WORLD_W - 34 && s4.player.y <= G.WORLD_H - 34);
}

console.log('— quests and dialogue');
{
  const s = play(20261224);
  check('quest 1 is the elder', G.questDef(s).id === 'elder');
  s.player.x = s.villagers[0].x; s.player.y = s.villagers[0].y + 30;
  G.interact(s);
  check('talking to Elder Mira opens the story',
    s.quest === 1 && s.dialogue && s.dialogue.name === 'ELDER MIRA');
  const herbs = s.world.pickups.filter(q => q.kind === 'herb');
  for (const h of herbs.slice(0, 5)) {
    s.player.x = h.x; s.player.y = h.y;
    sim(s, 0.1);
  }
  check('five moonherb advance to the shrines', s.quest === 2 && s.herbs === 5);
  for (const b of s.world.braziers) {
    s.player.x = b.x; s.player.y = b.y + 40;
    G.interact(s);
  }
  check('three lit shrines advance to the wolves',
    s.quest === 3 && s.world.braziers.every(b => b.lit));
  const pack = s.creatures.filter(c => c.kind === 'wolf' && c.pack);
  check('quest pack dens on the highland road', pack.length === 5);
  for (const w of pack.slice(0, 3)) {
    w.hp = 1; w.x = s.player.x + 40; w.y = s.player.y;
    s.player.face = 0; s.player.swingCd = 0;
    G.swingSword(s);
  }
  check('three wolves driven off advance to the shards', s.quest === 4);
  const shards = s.world.pickups.filter(q => q.kind === 'shard' && !q.taken);
  for (const q of shards.slice(0, 8)) {
    s.player.x = q.x; s.player.y = q.y;
    sim(s, 0.1);
  }
  check('eight shards advance to the summit', s.quest === 5 && s.shards === 8);
  s.player.x = G.SUMMIT.x; s.player.y = G.SUMMIT.y + 50;
  G.interact(s);
  check('the altar wakes: Dawn of Aurelia', s.phase === 'won' && s.won);
  check('win earns at least one star', G.stars(s) >= 1);
  const early = play(20261224);
  early.player.x = G.SUMMIT.x; early.player.y = G.SUMMIT.y + 50;
  G.interact(early);
  check('altar sleeps before the quests are done', early.phase === 'play');
}

console.log('— combat and creatures');
{
  const s = play(20261224);
  const wolf = s.creatures.find(c => c.kind === 'wolf');
  wolf.x = s.player.x + 46; wolf.y = s.player.y;
  s.player.face = 0;
  G.swingSword(s);
  check('sword hits in the facing arc', wolf.hp === 2 && s.stats.hits === 1);
  s.player.swingCd = 0; s.player.face = Math.PI;
  G.swingSword(s);
  check('sword whiffs behind the hero', wolf.hp === 2);
  const rabbit = s.creatures.find(c => c.kind === 'rabbit');
  rabbit.x = s.player.x + 60; rabbit.y = s.player.y;
  sim(s, 0.5);
  check('rabbits flee the hero',
    Math.hypot(rabbit.x - s.player.x, rabbit.y - s.player.y) > 60);
  const deer = s.creatures.find(c => c.kind === 'deer');
  deer.x = s.player.x + 90; deer.y = s.player.y;
  const d0 = Math.hypot(deer.x - s.player.x, deer.y - s.player.y);
  sim(s, 0.5);
  check('deer startle and bound away',
    Math.hypot(deer.x - s.player.x, deer.y - s.player.y) > d0);
  const s2 = play(20261224);
  s2.quest = 3;
  const w2 = s2.creatures.find(c => c.kind === 'wolf' && c.pack);
  w2.x = s2.player.x + 200; w2.y = s2.player.y;
  sim(s2, 1.2);
  check('quest wolves hunt the hero', w2.state === 'chase' &&
    Math.hypot(w2.x - s2.player.x, w2.y - s2.player.y) < 200);
  const s3 = play(20261224);
  s3.player.hp = 1;
  const w3 = s3.creatures.find(c => c.kind === 'wolf');
  w3.x = s3.player.x + 30; w3.y = s3.player.y;
  sim(s3, 0.6);
  check('a fall sends the hero home, healed',
    s3.deaths === 1 && s3.player.hp === s3.player.maxHp);
  check('villagers wander but stay near home', (() => {
    const v = play(20261224);
    sim(v, 30);
    return v.villagers.every(q =>
      Math.hypot(q.x - q.homeX, q.y - q.homeY) < 260);
  })());
}

console.log('— day cycle, weather, scene');
{
  check('noon is brighter than midnight',
    G.daylight(0.5) > 0.9 && G.daylight(0) < 0.2);
  check('dusk has an ember tint', !!G.skyTint(0.76));
  const s = play(20261224);
  const t0 = s.dayT;
  sim(s, 10);
  check('time flows', s.dayT > t0 && s.time > 9.9);
  const prims = G.buildScene(s);
  check('scene renders thousands of primitives', prims.length > 2500);
  check('every primitive is a known kind',
    prims.every(q => ['rect','grad','rrect','circle','ring','line','poly']
      .includes(q.t)));
  const title = G.createGame(20261224);
  check('title scene renders', G.buildScene(title).length > 1500);
  const won = play(20261224);
  won.quest = 5; won.shards = 11;
  G.winGame(won);
  check('win scene renders at dawn',
    G.buildScene(won).length > 1500 && G.daylight(won.dayT) > 0.4);
  check('objective marker tracks the quest',
    G.objective(play(20261224)).label === 'ELDER MIRA');
  check('clock format', G.fmtTime(79) === '1:19' && G.fmtTime(600) === '10:00');
}

console.log('— the bot hero finishes the story');
for (const seed of [20261224, 99, 1234]) {
  const s = play(seed);
  s.bot = true;
  let guard = 0;
  while (s.phase !== 'won' && guard++ < 60 * 600) G.update(s, G.NO_INPUT, STEP);
  check('seed ' + seed + ': bot wins in ' + G.fmtTime(s.winTime) +
    ' (' + G.stars(s) + ' stars, ' + s.shards + ' shards, ' +
    s.wolvesDown + ' wolves)', s.phase === 'won');
}

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
