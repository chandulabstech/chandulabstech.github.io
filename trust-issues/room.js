// Room rules. Runs in the room creator's browser (and in the tests).
(function (root) {
  const AFTER_WIN_MS = 20000, COUNTDOWN_MS = 3500;
  const COOLDOWN = { anvil: 4000, flip: 12000, wind: 9000, banana: 6000 };
  const COLORS = ['#ff5a5f', '#3ec1ff', '#ffd23f', '#7ee081', '#c58bff', '#ff9f43', '#ff7ac6', '#4ee0c1'];

  function create(code) {
    let nextId = 1;
    const room = { code, players: [], round: null, trollTurn: 0, level: 1 };
    const send = (ws, msg) => ws.send(msg);
    const all = (room, msg) => room.players.forEach((p) => send(p.ws, msg));
    const pub = (p) => ({ id: p.id, name: p.name, color: p.color, wins: p.wins });
    const lobby = (room) => all(room, { t: 'lobby', code: room.code, host: room.players[0].id, level: room.level, playing: !!room.round, players: room.players.map(pub) });

function start(room) {
  if (room.round) return;
  const solo = room.players.length < 2;
  const troll = solo ? null : room.players[room.trollTurn++ % room.players.length].id;
  for (const p of room.players) Object.assign(p, { deaths: 0, trust: 0, kills: 0, time: 0, playing: true, cd: {} });
  const length = Math.min(150000 + (room.level - 1) * 8000, 300000);
  room.round = { troll, endsAt: Date.now() + COUNTDOWN_MS + length, winner: null };
  room.round.timer = setTimeout(() => finish(room), COUNTDOWN_MS + length);
  all(room, { t: 'start', seed: Math.floor(Math.random() * 1e9), level: room.level, troll, countdown: COUNTDOWN_MS, length });
}

function finish(room) {
  const round = room.round;
  if (!round) return;
  clearTimeout(round.timer);
  room.round = null;
  const list = room.players.filter((p) => p.playing);
  const best = (key) => list.filter((p) => p[key] > 0).sort((a, b) => b[key] - a[key])[0];
  const awards = [];
  const winner = list.find((p) => p.id === round.winner);
  if (winner) { room.level++; winner.wins++; awards.push(['🏆 Somehow Won', winner.name]); }
  else awards.push(['🤡 Nobody Won', 'Embarrassing']);
  const faller = best('deaths'), trusting = best('trust'), menace = best('kills');
  if (faller) awards.push(['💀 Professional Faller', `${faller.name} (${faller.deaths})`]);
  if (trusting) awards.push(['🥺 Most Trusting', `${trusting.name} (${trusting.trust})`]);
  if (menace) awards.push(['😈 Biggest Menace', `${menace.name} (${menace.kills})`]);
  all(room, { t: 'over', awards });
  if (room.players.length) lobby(room);
}

function checkDone(room) {
  if (!room.round) return;
  const racers = room.players.filter((p) => p.playing && p.id !== room.round.troll);
  if (racers.every((p) => p.time)) finish(room);
}


    function onMessage(ws, m) {
      if (m.t === 'join') {
        if (ws.me) return;
        if (room.players.length >= 8) return send(ws, { t: 'error', text: 'That room is full.' });
        const color = COLORS.find((c) => !room.players.some((p) => p.color === c));
        const name = String(m.name || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 12) || 'Player ' + nextId;
        const me = { id: nextId++, ws, name, color, wins: 0, playing: false };
        room.players.push(me);
        ws.me = me;
        send(ws, { t: 'you', id: me.id });
        return lobby(room);
      }
      const me = ws.me;
      if (!me || !room.players.includes(me)) return;
  const round = room.round;
  if (m.t === 'start' && me === room.players[0]) return start(room);
  if (m.t === 'level' && me === room.players[0] && !round) {
    room.level = Math.max(1, Math.min(999, room.level + (Math.trunc(+m.d) || 0)));
    return lobby(room);
  }
  if (!round || !me.playing) return;
  const troll = me.id === round.troll;
  const others = (msg) => room.players.forEach((p) => p !== me && send(p.ws, msg));

  if (m.t === 'pos' && !troll) return others({ t: 'pos', id: me.id, x: +m.x || 0, y: +m.y || 0, dead: !!m.dead });
  if (m.t === 'die' && !troll) {
    me.deaths++;
    const by = room.players.find((p) => p.id === round.troll);
    if (m.by === 'troll' && by) by.kills++;
    return all(room, { t: 'died', id: me.id, deaths: me.deaths, cause: String(m.by).slice(0, 12) });
  }
  if (m.t === 'trust' && !troll) { me.trust++; return; }
  if (m.t === 'button' && !troll) return all(room, { t: 'button', id: me.id, backfire: Math.random() < 0.5 });
  if (m.t === 'haunt' && !troll) return others({ t: 'banana', x: +m.x || 0, from: me.name });
  if (m.t === 'trap' && troll && COOLDOWN.hasOwnProperty(m.kind)) {
    const now = Date.now();
    if (now < (me.cd[m.kind] || 0)) return;
    me.cd[m.kind] = now + COOLDOWN[m.kind] - 100;
    return all(room, { t: 'trap', kind: m.kind, x: +m.x || 0 });
  }
  if (m.t === 'finish' && !troll && !me.time) {
    me.time = Date.now();
    if (!round.winner) {
      round.winner = me.id;
      clearTimeout(round.timer);
      const left = Math.max(0, Math.min(AFTER_WIN_MS, round.endsAt - Date.now()));
      round.timer = setTimeout(() => finish(room), left);
      all(room, { t: 'winner', id: me.id, left });
    }
    checkDone(room);
  }
}

    function leave(ws) {
      if (!room.players.includes(ws.me)) return;
      const me = ws.me;
      room.players = room.players.filter((p) => p !== me);
      if (!room.players.length) return room.round && clearTimeout(room.round.timer);
      all(room, { t: 'left', id: me.id });
      lobby(room);
      if (room.round && room.round.troll === me.id) finish(room);
      else checkDone(room);
    }

    // conn needs a send(message) method.
    return {
      connect: (conn) => ({
        message(m) {
          // A malformed message from a stranger must not break the room.
          try { if (m && typeof m === 'object') onMessage(conn, m); } catch (e) { console.error('bad message:', e.message); }
        },
        close: () => leave(conn),
      }),
    };
  }

  const api = { create };
  if (typeof module !== 'undefined') module.exports = api;
  else root.Room = api;
})(this);
