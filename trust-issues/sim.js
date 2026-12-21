// Level and movement, shared by the browser game and the tests.
(function (root) {
  const C = { W: 30, H: 36, GRAV: 1800, JUMP: 660, RUN: 260, FLOOR: 440, DEATH_Y: 640 };

  function rng(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const floor = (x, w) => ({ x, y: C.FLOOR, w, h: 200 });
  const step = (x, y, w) => ({ x, y, w, h: 22 });

  const MIX = ['gap', 'gap', 'fake', 'steps', 'crumble'];
  // Joke traps. None of them can block the route: they can all be waited out, jumped or survived.
  const GAGS = ['toilet', 'chicken', 'box', 'lag', 'fakeflag'];
  const NASTY = ['spikes', 'spikes', 'banana', 'spring', 'button', ...GAGS];
  // Each level takes the next theme; after the last one they repeat, harder.
  const THEMES = [
    { name: 'TRAINING (LOL)', sky: '#86cdfa', top: '#63c74d', dirt: '#8a5a44', ways: MIX, nasty: NASTY },
    { name: 'CRUMBLE CANYON', sky: '#ffb38a', top: '#e8a04c', dirt: '#a8502f', ways: ['crumble', 'crumble', 'crumble', 'gap'], nasty: ['none', 'spikes', 'button'] },
    { name: 'SPIKE FACTORY', sky: '#9aa5b1', top: '#ffd23f', dirt: '#3d4451', ways: ['gap', 'steps'], nasty: ['spikes'] },
    { name: 'THE MOON (floaty)', sky: '#0b0c1e', top: '#e6e6f0', dirt: '#7d7f96', ways: ['gap', 'fake', 'steps'], nasty: ['spikes', 'button', 'none'], grav: 0.5, gap: 110 },
    { name: 'ICE RINK (no brakes)', sky: '#d6f3ff', top: '#ffffff', dirt: '#5fa8d3', ways: ['gap', 'gap', 'fake'], nasty: ['spikes', 'none', 'button'], ice: true },
    { name: 'LIGHTS OUT', sky: '#3b2a5c', top: '#8f6bd1', dirt: '#2a1f40', ways: MIX, nasty: NASTY, dark: true },
    { name: 'BANANA REPUBLIC', sky: '#fff1a8', top: '#3fae5a', dirt: '#6b4a1f', ways: ['gap', 'fake', 'steps'], nasty: ['banana', 'banana', 'spring'] },
    { name: 'HURRICANE', sky: '#7b8fa6', top: '#4f9d8f', dirt: '#4a4a5a', ways: ['gap', 'steps', 'fake'], nasty: ['spikes', 'none', 'button'], gust: true },
    { name: 'CHICKEN FARM 🐔', sky: '#bfe8ff', top: '#d9b44a', dirt: '#7a4b2a', ways: ['gap', 'fake'], nasty: ['chicken', 'chicken', 'box'] },
    { name: 'TOILET STORM 🚽', sky: '#c9f2e9', top: '#ffffff', dirt: '#58a4a0', ways: ['gap', 'steps', 'fake'], nasty: ['toilet', 'toilet', 'lag'] },
    { name: 'UPSIDE DOWN 🙃', sky: '#ffd1f0', top: '#ff6fb5', dirt: '#6d3b7a', ways: ['gap', 'fake', 'steps'], nasty: ['box', 'spikes', 'toilet'], upside: true },
    { name: 'MIRROR WORLD 🪞', sky: '#cfd8ff', top: '#8fa0e8', dirt: '#3f4a7a', ways: ['gap', 'fake', 'crumble'], nasty: ['fakeflag', 'chicken', 'banana'], mirror: true },
  ];
  const themeOf = (n) => THEMES[(n - 1) % THEMES.length];

  // Level 1 is hand-made. Every level after it is built from the level number,
  // so it is the same for everyone and there is no last one.
  function first() {
    return {
      solids: [
        floor(0, 620), floor(730, 420), floor(1270, 500),
        step(1860, 390, 110), step(2060, 340, 110),
        floor(2250, 650), floor(3020, 260),
        step(3380, 390, 100), step(3570, 350, 100),
        floor(3760, 560), floor(4430, 770),
      ],
      fakes: [floor(1150, 120), floor(2900, 120), floor(4320, 110)],
      crumbles: [], spikes: [], springs: [],
      gags: [{ type: 'chicken', x: 1620 }, { type: 'box', x: 2680 }, { type: 'toilet', x: 4190 }],
      signs: [
        { x: 1080, text: 'SAFE PATH →' }, { x: 2830, text: 'TRUST ME →' },
        { x: 4250, text: 'ALMOST THERE!' },
      ],
      bananas: [{ x: 520 }, { x: 2420 }, { x: 3950 }],
      buttons: [{ x: 900 }, { x: 4050 }],
      checkpoints: [{ x: 1350 }, { x: 2320 }, { x: 3820, shy: true }],
      endAt: 4430,
    };
  }

  const LIES = ['SAFE PATH →', 'TRUST ME →', 'ALMOST THERE!', 'NO TRAPS →', 'FREE WIN →', 'DEV WAS NICE →'];

  function generate(n) {
    const r = rng(n * 7919);
    const pick = (list) => list[Math.floor(r() * list.length)];
    const between = (a, b) => Math.round(a + r() * (b - a));
    const lv = { solids: [], fakes: [], crumbles: [], spikes: [], springs: [], signs: [], bananas: [], buttons: [], checkpoints: [], gags: [] };
    const theme = themeOf(n);
    const hard = Math.min(1, (n - 2) / 12);
    const chunks = Math.min(6 + Math.floor(n / 2), 16);
    let x = 0;
    const ground = (w) => { lv.solids.push(floor(x, w)); x += w; };
    ground(520);
    for (let i = 0; i < chunks; i++) {
      // 1. How you get to the next piece of floor.
      const way = pick(theme.ways);
      if (way === 'gap') x += between(90, 110 + 35 * hard) + (theme.gap || 0);
      if (way === 'fake') {
        const w = between(100, 125);
        lv.signs.push({ x: x - 70, text: pick(LIES) });
        lv.fakes.push(floor(x, w));
        x += w;
      }
      if (way === 'steps' || way === 'crumble') {
        const count = between(2, 3);
        for (let k = 0; k < count; k++) {
          x += 90;
          const s = step(x, k % 2 ? 340 : 390, between(95, 120) - Math.round(15 * hard));
          (way === 'crumble' ? lv.crumbles : lv.solids).push(s);
          x += s.w;
        }
        x += 90;
      }
      // 2. The floor, with something nasty in the middle of it.
      const w = between(620, 720), mid = x + Math.round(w / 2);
      if (i % 3 === 2) lv.checkpoints.push({ x: x + 50 });
      const nasty = pick(theme.nasty);
      if (nasty === 'spikes') lv.spikes.push({ x: mid - 20, w: between(40, 50 + 30 * hard) });
      if (nasty === 'banana') lv.bananas.push({ x: mid });
      if (nasty === 'spring') lv.springs.push({ x: mid });
      if (nasty === 'button') lv.buttons.push({ x: mid });
      if (GAGS.includes(nasty)) lv.gags.push({ type: nasty, x: mid });
      ground(w);
    }
    x += between(90, 120);
    lv.checkpoints.push({ x: x + 40, shy: true });
    lv.endAt = x;
    lv.solids.push(floor(x, 770));
    return lv;
  }

  // Turns stretches of ordinary ground into holes that look exactly like ground.
  // Where they are changes every round, so yesterday's safe path is today's trap.
  function betray(lv, n, r) {
    const W = 100, EDGE = 100, CLEAR = 100;
    const things = [
      ...lv.spikes.map((s) => [s.x, s.x + s.w]),
      ...[...lv.bananas, ...lv.springs, ...lv.buttons, ...lv.checkpoints, ...lv.gags].map((o) => [o.x - 20, o.x + 40]),
    ];
    const spots = [];
    for (const f of lv.solids) {
      if (f.y !== C.FLOOR || f.x >= lv.endAt) continue;
      const free = [];
      // The first floor keeps extra room so nobody drops in at the start.
      for (let x = f.x + (f.x === 0 ? 220 : EDGE); x + W <= f.x + f.w - EDGE; x += 10)
        if (things.every(([a, b]) => x + W + CLEAR <= a || x >= b + CLEAR)) free.push(x);
      if (free.length) spots.push({ f, x: free[Math.floor(r() * free.length)] });
    }
    const count = Math.min(2 + Math.floor(n / 3), 5);
    while (spots.length > count) spots.splice(Math.floor(r() * spots.length), 1);
    for (const { f, x } of spots) {
      lv.solids.splice(lv.solids.indexOf(f), 1, floor(f.x, x - f.x), floor(x + W, f.x + f.w - x - W));
      lv.fakes.push(floor(x, W));
    }
  }

  function level(n, seed) {
    const lv = n > 1 ? generate(n) : first();
    const at = lv.endAt;
    lv.fakeFinish = { x: at + 170 };
    lv.doors = [{ x: at + 350 }, { x: at + 430 }, { x: at + 510 }];
    const r = rng(seed || 1);
    lv.goodDoor = Math.floor(r() * 3);
    betray(lv, n, r);
    lv.theme = themeOf(n);
    lv.gate = at + 560;
    lv.finish = { x: at + 700 };
    lv.end = at + 770;
    return lv;
  }

  const spikeBox = (s) => ({ x: s.x, y: C.FLOOR - 16, w: s.w, h: 16 });
  const springBox = (s) => ({ x: s.x - 18, y: C.FLOOR - 12, w: 36, h: 12 });

  const body = (x, y) => ({ x, y, vx: 0, vy: 0, ground: false, coyote: 0, slide: 0 });

  const overlap = (p, s) => p.x < s.x + s.w && p.x + C.W > s.x && p.y < s.y + s.h && p.y + C.H > s.y;

  // input: { left, right, jump }. wind is an extra horizontal speed.
  function move(p, input, solids, dt, wind, theme = {}) {
    let dir = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    if (p.slide > 0) { p.slide -= dt; p.vx = p.push || 420; } else if (theme.ice) p.vx += Math.max(-600 * dt, Math.min(600 * dt, dir * C.RUN - p.vx));
    else p.vx = dir * C.RUN;
    p.coyote = p.ground ? 0.09 : p.coyote - dt;
    if (input.jump && p.coyote > 0) { p.vy = -C.JUMP; p.coyote = 0; p.slide = 0; }
    p.vy = Math.min(p.vy + C.GRAV * (theme.grav || 1) * dt, 900);

    p.x = Math.max(0, p.x + (p.vx + (wind || 0)) * dt);
    for (const s of solids) {
      if (overlap(p, s)) p.x = p.x + C.W / 2 < s.x + s.w / 2 ? s.x - C.W : s.x + s.w;
    }
    p.y += p.vy * dt;
    p.ground = false;
    for (const s of solids) {
      if (!overlap(p, s)) continue;
      if (p.vy > 0) { p.y = s.y - C.H; p.ground = true; } else p.y = s.y + s.h;
      p.vy = 0;
    }
  }

  const api = { C, rng, level, body, move, overlap, spikeBox, springBox, themeOf };
  if (typeof module !== 'undefined') module.exports = api;
  else root.Sim = api;
})(this);
