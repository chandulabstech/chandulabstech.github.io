const { C, level, body, move, overlap, spikeBox, springBox } = Sim;
const $ = (id) => document.getElementById(id);
const canvas = $('game'), g = canvas.getContext('2d');
const touch = matchMedia('(pointer: coarse)').matches;
const COOL = { anvil: 4, banana: 6, wind: 9, flip: 12 };
const ROASTS = {
  toilet: ['Death by toilet. Tell no one.', 'Flushed.'],
  spikes: ['Pointy things hurt. Who knew.', 'You sat on it.'],
  fall: ['Gravity: 1. You: 0.', 'Skill issue. Also floor issue.', 'The ground was right there.', 'Bold strategy.'],
  fake: ['You believed the floor?', 'That floor was a paid actor.', 'Never trust a sign.'],
  troll: ['Your own FRIEND did that.', 'Delivered with love 🪨', 'Blocked and reported.'],
  trophy: ['LOL. That was not the finish.', 'You did a victory dance for NOTHING.'],
  door: ['Wrong door, bestie.', '1 in 3. You picked wrong.'],
  button: ['It said DON\'T.', 'Can you read?'],
};

let net, myId, host, players = [], round = null, code = '';
const input = { left: false, right: false, jump: false };

/* ---------- sound ---------- */
let audio;
function beep(from, to, time, type = 'square', vol = 0.08) {
  if (!audio) return;
  const o = audio.createOscillator(), a = audio.createGain();
  o.type = type;
  o.frequency.setValueAtTime(from, audio.currentTime);
  o.frequency.exponentialRampToValueAtTime(to, audio.currentTime + time);
  a.gain.setValueAtTime(vol, audio.currentTime);
  a.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + time);
  o.connect(a).connect(audio.destination);
  o.start();
  o.stop(audio.currentTime + time);
}
const sfx = {
  jump: () => beep(300, 620, 0.12),
  die: () => beep(500, 60, 0.5, 'sawtooth'),
  slip: () => beep(900, 200, 0.35, 'triangle', 0.15),
  boom: () => beep(160, 30, 0.6, 'sawtooth', 0.2),
  yay: () => [523, 659, 784].forEach((f, i) => setTimeout(() => beep(f, f, 0.2), i * 110)),
};

/* ---------- menu + network ---------- */
const show = (id) => ['menu', 'lobby', 'over'].forEach((s) => $(s).classList.toggle('hidden', s !== id));
const send = (m) => net && net.send(m);
const roomLink = () => `${location.origin}${location.pathname}?r=${code}`;
$('code').value = new URLSearchParams(location.search).get('r') || '';
$('name').value = localStorage.name || '';

$('play').onclick = () => {
  audio = audio || new (window.AudioContext || window.webkitAudioContext)();
  localStorage.name = $('name').value;
  $('error').textContent = 'Connecting…';
  $('play').disabled = true;
  // Phones: go full screen and lock sideways where the browser allows it (Android). Others see the turn-your-phone screen.
  if (touch && document.documentElement.requestFullscreen && !document.fullscreenElement) {
    document.documentElement.requestFullscreen({ navigationUI: 'hide' })
      .then(() => screen.orientation && screen.orientation.lock && screen.orientation.lock('landscape'))
      .catch(() => {});
  }
  if (net) net.close();
  net = Net.open({
    name: $('name').value,
    code: $('code').value.trim().toUpperCase(),
    onMessage: handle,
    onClose: () => disconnected('The host left or the connection dropped.'),
    onError: disconnected,
  });
};
function disconnected(text) {
  endRound();
  show('menu');
  $('play').disabled = false;
  $('error').textContent = text;
}
$('start').onclick = () => send({ t: 'start' });
document.querySelectorAll('[data-level]').forEach((b) => (b.onclick = () => send({ t: 'level', d: +b.dataset.level })));
$('again').onclick = () => show('lobby');
$('invite').onclick = async () => {
  const url = roomLink();
  const text = 'I bet you can\'t beat this. The floor lies 💀';
  try {
    if (navigator.share) await navigator.share({ title: 'Trust Issues', text, url });
    else { await navigator.clipboard.writeText(`${text} ${url}`); $('invite').textContent = '✅ Link copied'; }
  } catch { prompt('Copy this link:', url); }
};

const who = (id) => players.find((p) => p.id === id) || { name: '???', color: '#888' };

function handle(m) {
  if (m.t === 'error') {
    $('error').textContent = m.text;
    net.close(); $('play').disabled = false;
  } else if (m.t === 'you') myId = m.id;
  else if (m.t === 'lobby') {
    players = m.players; host = m.host; code = m.code;
    $('roomcode').textContent = code;
    $('players').replaceChildren(...players.map((p) => {
      const el = document.createElement('span');
      el.style.background = p.color;
      el.textContent = `${p.id === host ? '👑 ' : ''}${p.name}${p.wins ? ' 🏆' + p.wins : ''}`;
      return el;
    }));
    $('level').textContent = `LEVEL ${m.level} · ${Sim.themeOf(m.level).name}`;
    document.querySelectorAll('[data-level]').forEach((b) => b.classList.toggle('hidden', host !== myId || m.playing));
    $('start').classList.toggle('hidden', host !== myId || m.playing);
    $('start').textContent = players.length < 2 ? 'PRACTICE ALONE' : 'START';
    $('waiting').textContent = m.playing ? 'Round in progress. You are in the next one.' : 'Waiting for the host to start…';
    $('waiting').classList.toggle('hidden', host === myId && !m.playing);
    if (!round && $('over').classList.contains('hidden')) show('lobby');
  } else if (m.t === 'start') startRound(m);
  else if (!round) return;
  else if (m.t === 'pos') {
    const o = round.others[m.id] || (round.others[m.id] = { x: m.x, y: m.y, deaths: 0 });
    Object.assign(o, { tx: m.x, ty: m.y, dead: m.dead });
  } else if (m.t === 'left') delete round.others[m.id];
  else if (m.t === 'died') {
    if (m.id === myId) round.deaths = m.deaths;
    else if (round.others[m.id]) round.others[m.id].deaths = m.deaths;
    if (m.id !== myId) say(`${who(m.id).name} died. ${m.deaths > 4 ? 'Again. 💀' : '💀'}`);
  } else if (m.t === 'button') {
    const mine = m.id === myId;
    say(`${who(m.id).name} pressed DON'T PRESS!`);
    if (!round.troll && !round.done && mine === m.backfire) {
      if (mine) die('button'); else flip(4);
    }
  } else if (m.t === 'banana') {
    round.bananas.push({ x: m.x, until: round.time + 15 });
    say(`👻 ${m.from} left you a present`);
  } else if (m.t === 'trap') trap(m);
  else if (m.t === 'winner') {
    say(`🏆 ${who(m.id).name} finished! ${Math.round(m.left / 1000)}s left`);
    round.end = Math.min(round.end, round.time + m.left / 1000);
    sfx.yay();
  } else if (m.t === 'over') {
    endRound();
    drawCard(m.awards);
    show('over');
  }
}

/* ---------- round ---------- */
function startRound(m) {
  show(null);
  round = {
    lv: level(m.level, m.seed), n: m.level, crumbling: new Map(), sprung: 0, used: new Map(), toilets: [], chickens: [], lag: 0, upside: 0, troll: m.troll === myId, trollId: m.troll,
    time: -m.countdown / 1000, end: m.length / 1000,
    p: body(60, C.FLOOR - C.H), spawn: 60, deadFor: 0, done: false, deaths: 0,
    others: {}, bananas: [], anvils: [], wind: 0, flip: 0, cam: 0, victim: 0,
    revealed: new Set(), shyDodges: 0, pressed: new Set(), popped: false, cd: {}, msg: '', msgFor: 0, sent: 0, haunted: false,
  };
  round.bananas = round.lv.bananas.map((b) => ({ ...b }));
  $('left').classList.toggle('hidden', !touch || round.troll);
  $('right').classList.add('hidden');
  $('troll').classList.toggle('hidden', !round.troll);
  // The gate after the doors is too tall to jump.
  round.wall = { x: round.lv.gate, y: -600, w: 20, h: 1040 };
  round.intro = 4;
  say(round.troll ? '😈 YOU are the Troll. Ruin their day.' : m.troll ? `😈 ${who(m.troll).name} is the Troll. Run!` : 'Practice run. Trust nothing.');
}

function endRound() {
  round = null;
  input.left = input.right = input.jump = false;
  ['left', 'right', 'troll'].forEach((id) => $(id).classList.add('hidden'));
}

function say(text, time = 2.5) { round.msg = text; round.msgFor = time; }
const roast = (kind) => say(ROASTS[kind][Math.floor(Math.random() * ROASTS[kind].length)]);
function flip(t) { round.flip = t; say('🔄 CONTROLS FLIPPED'); sfx.slip(); }

function die(cause) {
  if (round.deadFor > 0 || round.done) return;
  round.deadFor = 2.5;
  round.haunted = false;
  round.deathX = round.p.x;
  send({ t: 'die', by: cause });
  roast(ROASTS[cause] ? cause : 'fall');
  sfx.die();
}

function sendBack(cause) {
  send({ t: 'trust' });
  die(cause);
}

function trap(m) {
  if (m.kind === 'anvil') round.anvils.push({ x: m.x, y: -60, wait: 0.8 });
  if (m.kind === 'banana') round.bananas.push({ x: m.x, until: round.time + 15 });
  if (m.kind === 'wind') { round.wind = 2; say('💨 WINDY'); beep(200, 90, 1.5, 'triangle', 0.12); }
  if (m.kind === 'flip' && !round.troll) flip(5);
  if (m.kind === 'flip' && round.troll) say('🔄 Flipped them');
}

// Where the Troll's camera is looking.
function victim() {
  const list = Object.entries(round.others).sort((a, b) => b[1].x - a[1].x);
  return list.length ? list[round.victim % list.length] : null;
}

function useTrap(kind) {
  if (!round || !round.troll || round.time < 0) return;
  if (kind === 'next') return void round.victim++;
  if ((round.cd[kind] || 0) > round.time) return;
  const v = victim();
  if (!v) return;
  round.cd[kind] = round.time + COOL[kind];
  const lead = v[1].tx > v[1].x + 1 ? 1 : v[1].tx < v[1].x - 1 ? -1 : 0;
  send({ t: 'trap', kind, x: v[1].tx + lead * (kind === 'anvil' ? 190 : 230) });
}

/* ---------- controls ---------- */
const KEYS = { ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowUp: 'jump', KeyW: 'jump', Space: 'jump' };
const TRAP_KEYS = { Digit1: 'anvil', Digit2: 'banana', Digit3: 'wind', Digit4: 'flip', Tab: 'next' };
addEventListener('keydown', (e) => {
  if (!round) return;
  if (KEYS[e.code]) { input[KEYS[e.code]] = true; e.preventDefault(); }
  if (e.code === 'KeyE') haunt();
  if (round.troll && TRAP_KEYS[e.code]) { useTrap(TRAP_KEYS[e.code]); e.preventDefault(); }
});
addEventListener('keyup', (e) => { if (KEYS[e.code]) input[KEYS[e.code]] = false; });
addEventListener('blur', () => { fingers.clear(); input.left = input.right = input.jump = false; });
addEventListener('contextmenu', (e) => e.preventDefault());
// Touch: every finger counts. Sliding between ◀ and ▶ switches direction without lifting.
const fingers = new Map();
function touchInput() {
  const was = input.jump;
  input.left = input.right = input.jump = false;
  for (const k of fingers.values()) if (k) input[k] = true;
  if (input.jump && !was) { jumpTap = performance.now(); if (navigator.vibrate) navigator.vibrate(12); }
  document.querySelectorAll('[data-k]').forEach((b) => b.classList.toggle('on', input[b.dataset.k]));
}
function keyAt(x, y) {
  const b = document.elementFromPoint(x, y);
  if (b && b.dataset && b.dataset.k) return b.dataset.k;
  // Near-misses on the move pad still count: left half of the pad is ◀, right half is ▶.
  const pad = $('left').getBoundingClientRect();
  if (!$('left').classList.contains('hidden') && y > pad.top - 50 && x < pad.right + 30) return x < (pad.left + pad.right) / 2 ? 'left' : 'right';
  const jp = $('right').getBoundingClientRect();
  if (!$('right').classList.contains('hidden') && y > jp.top - 50 && x > jp.left - 40) return 'jump';
  return null;
}
['left', 'right'].forEach((id) => {
  const pad = $(id);
  pad.onpointerdown = (e) => { e.preventDefault(); try { pad.setPointerCapture(e.pointerId); } catch (err) {} fingers.set(e.pointerId, keyAt(e.clientX, e.clientY)); touchInput(); };
  pad.onpointermove = (e) => { if (fingers.has(e.pointerId)) { fingers.set(e.pointerId, keyAt(e.clientX, e.clientY)); touchInput(); } };
  pad.onpointerup = pad.onpointercancel = (e) => { fingers.delete(e.pointerId); touchInput(); };
});
let jumpTap = -1e9;
addEventListener('keydown', (e) => { if (round && KEYS[e.code] === 'jump' && !e.repeat) jumpTap = performance.now(); });
document.querySelectorAll('[data-trap]').forEach((b) => (b.onpointerdown = () => useTrap(b.dataset.trap)));
// Phones: tap anywhere on the screen to jump (or to haunt, while you're a ghost).
canvas.onpointerdown = (e) => {
  e.preventDefault();
  if (!round || round.troll) return;
  if (round.deadFor > 0) return haunt();
  if (touch) { jumpTap = performance.now(); if (navigator.vibrate) navigator.vibrate(12); }
};

// Ghosts get one prank per death.
function haunt() {
  if (!round || round.troll || round.deadFor <= 0 || round.haunted) return;
  const ahead = Object.values(round.others).sort((a, b) => b.x - a.x)[0];
  if (!ahead) return;
  round.haunted = true;
  send({ t: 'haunt', x: ahead.x + 200 });
  say('👻 Banana dropped on the leader');
}

/* ---------- update ---------- */
function update(dt) {
  const r = round, p = r.p, lv = r.lv;
  r.time += dt;
  r.msgFor -= dt;
  r.wind = Math.max(0, r.wind - dt);
  r.flip = Math.max(0, r.flip - dt);
  r.bananas = r.bananas.filter((b) => !b.until || b.until > r.time);
  for (const o of Object.values(r.others)) {
    const k = Math.min(1, dt * 14);
    o.x += (o.tx - o.x) * k;
    o.y += (o.ty - o.y) * k;
  }
  for (const a of r.anvils) {
    if (a.wait > 0) a.wait -= dt;
    else a.y += 900 * dt;
  }
  r.anvils = r.anvils.filter((a) => a.y < 700);
  r.lag = Math.max(0, r.lag - dt);
  r.upside = Math.max(0, r.upside - dt);
  for (const t of r.toilets) t.y += 700 * dt;
  r.toilets = r.toilets.filter((t) => t.y < C.FLOOR - 10);
  for (const c of r.chickens) c.x -= 200 * dt;
  r.chickens = r.chickens.filter((c) => c.x > r.p.x - 500);
  if (r.troll) return;
  if (r.time < 0 || r.done) return;

  if (r.deadFor > 0) {
    r.deadFor -= dt;
    if (r.deadFor <= 0) Object.assign(p, body(r.spawn, C.FLOOR - C.H));
  } else {
    // One tap = one jump (holding doesn't keep jumping). A tap just before landing still counts.
    const jump = performance.now() - jumpTap < 150;
    if (jump && (p.ground || p.coyote - dt > 0)) jumpTap = -1e9;
    const keys = r.flip > 0 ? { left: input.right, right: input.left, jump } : { left: input.left, right: input.right, jump };
    const wasGround = p.ground;
    r.knock = keys.jump && !r.held && wasGround;
    r.held = keys.jump;
    move(p, keys, [...lv.solids, ...lv.crumbles.filter((c) => !gone(c)), r.wall], dt, r.wind > 0 ? -150 : lv.theme.gust && r.time % 6 > 4 ? -120 : 0, lv.theme);
    if (wasGround && p.vy < -500) sfx.jump();
    check();
  }
  if (r.time - r.sent > 0.066) {
    r.sent = r.time;
    send({ t: 'pos', x: Math.round(p.x), y: Math.round(p.y), dead: r.deadFor > 0 });
  }
}

// Joke traps go off when you get close, and reload after a few seconds.
function gags(mid) {
  const r = round, p = r.p;
  r.lv.gags.forEach((q) => {
    const near = q.type === 'toilet' ? mid > q.x - 90 && mid < q.x
      : q.type === 'chicken' ? mid > q.x - 200 && mid < q.x
      : overlap(p, { x: q.x - 18, y: C.FLOOR - 36, w: 36, h: 36 });
    if (!near || r.time - r.used.get(q) < 6) return;
    r.used.set(q, r.time);
    if (q.type === 'toilet') { r.toilets.push({ x: q.x, y: 110 }); beep(900, 300, 0.45, 'sine', 0.15); }
    if (q.type === 'chicken') { r.chickens.push({ x: q.x + 180 }); say('🐔 BAWK BAWK'); beep(700, 1100, 0.12); beep(900, 500, 0.3); }
    if (q.type === 'lag') { r.lag = 2.2; send({ t: 'trust' }); beep(120, 90, 0.8); }
    if (q.type === 'fakeflag') {
      Object.assign(p, { vy: -800, slide: 0.55, push: -380, ground: false, coyote: 0 });
      say('🚩 That flag was a LIE');
      send({ t: 'trust' });
      sfx.boom();
    }
    if (q.type === 'box') mystery();
  });
  for (const t of r.toilets) if (overlap(p, { x: t.x - 22, y: t.y, w: 44, h: 40 })) return die('toilet');
  for (const c of r.chickens) {
    if (!c.hit && overlap(p, { x: c.x - 15, y: C.FLOOR - 30, w: 30, h: 30 })) {
      c.hit = true;
      Object.assign(p, { vy: -350, slide: 0.45, push: -400, ground: false });
      say('🐔 Bullied by a chicken');
      sfx.slip();
    }
  }
}

function mystery() {
  const r = round;
  const prize = Math.floor(Math.random() * 4);
  sfx.yay();
  if (prize === 0) { r.upside = 4; say('🎁 Prize: the world is upside down'); }
  if (prize === 1) flip(4);
  if (prize === 2) { Object.assign(r.p, { vy: -1100, ground: false }); say('🎁 Prize: free flight!'); }
  if (prize === 3) say('🎁 The box was empty. Just like your skills.');
}

// A crumbling platform drops half a second after you touch it, then comes back.
const gone = (c) => { const t = round.time - round.crumbling.get(c); return t > 0.5 && t < 3; };

function check() {
  const r = round, p = r.p, lv = r.lv, mid = p.x + C.W / 2;
  const touching = (x, w = 30, h = 40) => overlap(p, { x: x - w / 2, y: C.FLOOR - h, w, h });

  lv.fakes.forEach((f, i) => {
    if (overlap(p, f) && !r.revealed.has(i)) { r.revealed.add(i); send({ t: 'trust' }); roast('fake'); }
  });
  if (p.y > C.DEATH_Y) return die('fall');
  for (const s of lv.spikes) if (overlap(p, spikeBox(s))) return die('spikes');
  for (const c of lv.crumbles) {
    const t = r.time - r.crumbling.get(c);
    if (p.ground && p.y + C.H === c.y && p.x + C.W > c.x && p.x < c.x + c.w && !(t < 3)) r.crumbling.set(c, r.time);
  }
  for (const s of lv.springs) {
    if (r.time > r.sprung && overlap(p, springBox(s))) {
      r.sprung = r.time + 1;
      Object.assign(p, { vy: -900, slide: 0.6, push: -360, ground: false, coyote: 0 });
      say('🌀 SHORTCUT! (backwards)');
      send({ t: 'trust' });
      beep(200, 900, 0.3);
    }
  }
  for (const a of r.anvils) if (a.wait <= 0 && overlap(p, { x: a.x - 25, y: a.y, w: 50, h: 40 })) return die('troll');
  for (let i = 0; i < r.bananas.length; i++) {
    if (p.ground && touching(r.bananas[i].x, 24, 16)) {
      r.bananas.splice(i, 1);
      p.slide = 0.7;
      p.push = 420;
      say('🍌 Wheeee');
      sfx.slip();
      break;
    }
  }
  gags(mid);
  if (r.deadFor > 0) return;
  lv.buttons.forEach((b, i) => {
    if (p.ground && !r.pressed.has(i) && touching(b.x, 36, 16)) { r.pressed.add(i); send({ t: 'button' }); roast('button'); }
  });
  lv.checkpoints.forEach((c) => {
    if (c.shy && r.shyDodges < 3 && Math.abs(mid - c.x) < 45) {
      r.shyDodges++;
      c.x += 110;
      say(['The flag is shy 🥺', 'It ran away again', 'Okay, last time, promise'][r.shyDodges - 1]);
    } else if (mid > c.x && mid < c.x + 60 && c.x > r.spawn && p.ground) {
      r.spawn = c.x;
      say('✅ Checkpoint (a real one, weirdly)');
      beep(600, 900, 0.15);
    }
  });
  if (!r.popped && touching(lv.fakeFinish.x, 40, 90)) {
    r.popped = true;
    sfx.boom();
    return sendBack('trophy');
  }
  // Stand at a door and press jump to open it.
  if (r.knock) {
    const i = lv.doors.findIndex((d) => Math.abs(mid - d.x) < 26);
    if (i === lv.goodDoor) {
      Object.assign(p, body(lv.gate + 40, C.FLOOR - C.H));
      say('🚪 Correct door?! Suspicious.');
      beep(600, 900, 0.2);
    } else if (i >= 0) {
      r.revealed.add('door' + i);
      return sendBack('door');
    }
  }
  if (touching(lv.finish.x, 40, 90)) {
    r.done = true;
    send({ t: 'finish' });
    say('🎉 You actually made it', 6);
    sfx.yay();
  }
}

/* ---------- drawing ---------- */
function text(t, x, y, size = 16, color = '#fff') {
  g.font = `bold ${size}px 'Comic Sans MS', system-ui`;
  g.textAlign = 'center';
  g.lineWidth = size / 5;
  g.strokeStyle = '#000a';
  g.strokeText(t, x, y);
  g.fillStyle = color;
  g.fillText(t, x, y);
}
const rect = (x, y, w, h, c) => { g.fillStyle = c; g.fillRect(x, y, w, h); };

function blob(x, y, pl, deaths, ghost) {
  g.globalAlpha = ghost ? 0.4 : 1;
  g.fillStyle = pl.color;
  g.beginPath();
  g.roundRect(x, y, C.W, C.H, 12);
  g.fill();
  for (const ex of [9, 21]) {
    g.fillStyle = '#fff';
    g.beginPath(); g.arc(x + ex, y + 13, 5.5, 0, 7); g.fill();
    g.fillStyle = '#111';
    g.beginPath(); g.arc(x + ex + 1, y + 13, 2.5, 0, 7); g.fill();
  }
  rect(x + 9, y + 25, 12, ghost ? 6 : 3, '#111');
  text(`${ghost ? '👻 ' : ''}${pl.name} 💀${deaths}`, x + C.W / 2, y - 8, 13);
  g.globalAlpha = 1;
}

function slab(s, theme) {
  rect(s.x, s.y, s.w, s.h, theme.dirt);
  rect(s.x, s.y, s.w, 12, theme.top);
}

function draw() {
  const dpr = devicePixelRatio || 1;
  const cw = innerWidth, ch = innerHeight;
  if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) {
    canvas.width = Math.round(cw * dpr);
    canvas.height = Math.round(ch * dpr);
  }
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  rect(0, 0, cw, ch, round ? round.lv.theme.sky : '#86cdfa');
  if (!round) return;
  const r = round, lv = r.lv;
  // Always show at least 700 x 540 of the world.
  const scale = Math.min(cw / 700, ch / 540), vw = cw / scale;
  const v = r.troll ? victim() : null;
  const focus = r.troll ? (v ? v[1].x : 0) : r.deadFor > 0 ? r.deathX : r.p.x;
  r.cam += (Math.max(0, Math.min(focus - vw * 0.35, lv.end - vw)) - r.cam) * 0.15;
  // Some levels (and unlucky boxes) show the world upside down or mirrored.
  if (lv.theme.upside || r.upside > 0) { g.translate(0, ch); g.scale(1, -1); }
  if (lv.theme.mirror) { g.translate(cw, 0); g.scale(-1, 1); }
  g.translate(0, (ch - 540 * scale) * 0.6);
  g.scale(scale, scale);
  g.translate(-r.cam, 0);

  // Hidden fake floors are merged with the real ground and drawn as one piece, so no seam gives them away.
  const exposed = (i) => r.troll || r.revealed.has(i);
  const ground = [];
  const pieces = [...lv.solids.filter((q) => q.y === C.FLOOR), ...lv.fakes.filter((f, i) => !exposed(i))];
  for (const q of pieces.sort((a, b) => a.x - b.x)) {
    const last = ground[ground.length - 1];
    if (last && q.x <= last.x + last.w) last.w = Math.max(last.w, q.x + q.w - last.x);
    else ground.push({ ...q });
  }
  ground.forEach((q) => slab(q, lv.theme));
  lv.solids.filter((q) => q.y !== C.FLOOR).forEach((q) => slab(q, lv.theme));
  lv.fakes.forEach((f, i) => { if (exposed(i)) { g.globalAlpha = 0.3; slab(f, lv.theme); g.globalAlpha = 1; } });
  rect(r.cam - 10, 700, vw + 20, 600, lv.theme.dirt);

  for (const c of lv.crumbles) {
    if (gone(c)) continue;
    const shaking = r.time - r.crumbling.get(c) <= 0.5 ? Math.sin(r.time * 60) * 3 : 0;
    rect(c.x + shaking, c.y, c.w, c.h, '#c9a36a');
    text('≋ ≋ ≋', c.x + c.w / 2 + shaking, c.y + 17, 14, '#5b3a29');
  }
  for (const s of lv.spikes) {
    g.fillStyle = '#e63946';
    for (let i = 0; i < s.w; i += 10) {
      const w = Math.min(10, s.w - i);
      g.beginPath(); g.moveTo(s.x + i, C.FLOOR); g.lineTo(s.x + i + w / 2, C.FLOOR - 18); g.lineTo(s.x + i + w, C.FLOOR); g.fill();
    }
  }
  for (const s of lv.springs) {
    rect(s.x - 18, C.FLOOR - 12, 36, 12, '#e83e8c');
    text('SHORTCUT', s.x, C.FLOOR - 24, 13, '#fff');
  }

  for (const s of lv.signs) {
    rect(s.x - 3, 390, 6, 50, '#5b3a29');
    rect(s.x - 62, 362, 124, 32, '#e8c48a');
    text(s.text, s.x, 384, 15);
  }
  for (const b of lv.buttons) {
    rect(b.x - 18, 432, 36, 8, '#555');
    rect(b.x - 12, 424, 24, 10, '#ff3b3b');
    text("DON'T PRESS", b.x, 405, 14, '#ffd23f');
  }
  for (const c of lv.checkpoints) {
    rect(c.x, 370, 4, 70, '#eee');
    rect(c.x + 4, 370, 34, 22, c.x <= r.spawn ? '#7ee081' : '#ff9f43');
  }
  for (const b of r.bananas) text('🍌', b.x, 438, 22);
  text('🏆', lv.fakeFinish.x, 432, r.popped ? 1 : 56);
  text(r.popped ? '💥' : 'FINISH!', lv.fakeFinish.x, 370, 20);
  lv.doors.forEach((d, i) => {
    const wrong = i !== lv.goodDoor;
    rect(d.x - 30, 355, 60, 85, '#6b6480');
    rect(d.x - 24, 370, 48, 70, r.revealed.has('door' + i) ? '#c0392b' : r.troll && !wrong ? '#2ecc71' : '#a0522d');
    text(String(i + 1), d.x, 410, 26);
  });
  rect(r.wall.x, r.wall.y, r.wall.w, r.wall.h, '#4a4560');
  text('JUMP AT A DOOR', lv.doors[1].x, 235, 20, '#ffd23f');
  text('🏆', lv.finish.x, 432, 56);
  text('real one', lv.finish.x, 370, 14);

  for (const q of lv.gags) {
    const ready = !(r.time - r.used.get(q) < 6);
    if (q.type === 'box') text(ready ? '🎁' : '📦', q.x, C.FLOOR - 4, 30);
    if (q.type === 'lag') text('⭐', q.x, C.FLOOR - 8, 28);
    if (q.type === 'fakeflag') { rect(q.x, 370, 4, 70, '#eee'); rect(q.x + 4, 370, 34, 22, '#ff9f43'); }
    if (q.type === 'chicken' && ready) text('🌽', q.x, C.FLOOR - 4, 22);
  }
  for (const t of r.toilets) text('🚽', t.x, t.y + 36, 44);
  for (const c of r.chickens) text('🐔', c.x, C.FLOOR - 4, 34);
  for (const a of r.anvils) {
    if (a.wait > 0) text('⚠️', a.x, 120, 34);
    else text('🪨', a.x, a.y + 36, 48);
  }
  for (const [id, o] of Object.entries(r.others)) blob(o.x, o.y, who(+id), o.deaths, o.dead);
  if (!r.troll) {
    const me = who(myId);
    if (r.deadFor > 0) blob(r.deathX, 300 + r.deadFor * 40, me, r.deaths, true);
    else blob(r.p.x, r.p.y, me, r.deaths, false);
  }

  // LIGHTS OUT: you only see around yourself. The Troll sees everything.
  if (lv.theme.dark && !r.troll) {
    const px = (r.p.x + C.W / 2 - r.cam) * scale, py = (r.p.y + C.H / 2) * scale + (ch - 540 * scale) * 0.6;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const light = g.createRadialGradient(px, py, 90 * scale, px, py, 230 * scale);
    light.addColorStop(0, '#0000');
    light.addColorStop(1, '#000f');
    g.fillStyle = light;
    g.fillRect(0, 0, cw, ch);
  }

  // HUD, in screen pixels.
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  // A completely fake "connection lost" screen. The game keeps running underneath.
  if (r.lag > 0) {
    rect(0, 0, cw, ch, '#000d');
    text(r.lag > 0.6 ? '📶 Connection lost…' : 'jk 😂', cw / 2, ch / 2, 30);
  }
  r.intro -= 1 / 60;
  if (r.intro > 0) {
    text(`LEVEL ${r.n}`, cw / 2, ch * 0.3, 26);
    text(lv.theme.name, cw / 2, ch * 0.3 + 44, Math.min(40, cw / 16), '#ffd23f');
  }
  if (lv.theme.gust && r.time > 0 && r.time % 6 > 3.2) text(r.time % 6 > 4 ? '💨💨💨' : '⚠️ GUST COMING', cw / 2, 130, 22);
  const small = Math.min(1, cw / 600);
  text(`LEVEL ${r.n}`, 60, 28, 18);
  if (r.intro <= 0) text(lv.theme.name, 90, 50, 13);
  text(`⏱ ${Math.max(0, Math.ceil(r.end - Math.max(0, r.time)))}`, cw / 2, 28, 24);
  if (r.time < 0) text(String(Math.ceil(-r.time)), cw / 2, ch / 2, 90, '#ffd23f');
  if (r.msgFor > 0) text(r.msg, cw / 2, 66, Math.max(14, 24 * small), '#ffd23f');
  if (r.flip > 0) text('LEFT = RIGHT 🙃', cw / 2, 100, 20, '#ff5a5f');
  if (touch && !r.troll && r.time < 6 && r.deadFor <= 0) text('👆 TAP ANYWHERE TO JUMP', cw / 2, ch * 0.3, 30);
  if (r.deadFor > 0 && !r.haunted && Object.keys(r.others).length) text(touch ? '👻 TAP to haunt the leader' : '👻 Press E to haunt the leader', cw / 2, ch * 0.3, 20);
  if (r.troll) {
    text(v ? `Watching: ${who(+v[0]).name}` : 'Waiting for victims…', cw / 2, 98, 18);
    document.querySelectorAll('#troll button[data-trap]').forEach((b) => (b.disabled = (r.cd[b.dataset.trap] || 0) > r.time));
  }
}

let last = performance.now();
function frame(now) {
  // Catch up in small steps so slow devices can't tunnel through floors.
  let left = Math.min(0.1, (now - last) / 1000);
  last = now;
  while (round && left > 0) {
    const dt = Math.min(left, 1 / 120);
    update(dt);
    left -= dt;
  }
  draw();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

/* ---------- shareable results card ---------- */
function drawCard(awards) {
  const card = $('card'), c = card.getContext('2d');
  c.fillStyle = '#1d1b3a'; c.fillRect(0, 0, 720, 720);
  c.textAlign = 'center';
  const line = (t, y, size, color) => {
    c.font = `bold ${size}px 'Comic Sans MS', system-ui`;
    c.fillStyle = color;
    c.fillText(t, 360, y, 680);
  };
  line('TRUST ISSUES', 100, 72, '#ffd23f');
  awards.forEach(([title, name], i) => {
    line(title, 200 + i * 115, 32, '#3ec1ff');
    line(name, 250 + i * 115, 44, '#fff');
  });
  line('Think you can do better? 💀', 685, 30, '#ff5a5f');
}
$('share').onclick = () => $('card').toBlob(async (blobData) => {
  const file = new File([blobData], 'trust-issues.png', { type: 'image/png' });
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], text: roomLink() });
      return;
    }
  } catch { return; }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  a.click();
});
