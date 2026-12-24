// Peer-to-peer connection. PeerJS's free service only introduces the players to each other.
const Net = (() => {
  const PREFIX = 'chandulabs-trustissues-';
  const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ';
  const newCode = () => Array.from({ length: 4 }, () => LETTERS[Math.floor(Math.random() * LETTERS.length)]).join('');
  const BEAT = 3000, SILENT = 30000, DIRECT_WAIT = 8000, RELAY_WAIT = 14000;
  const TOPIC = 'chandulabs-trustissues/';
  // More address finders help two phones on different networks reach each other directly.
  const ICE = { config: { iceServers: [
    { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
    { urls: 'stun:stun.cloudflare.com:3478' },
    { urls: ['turn:eu-0.turn.peerjs.com:3478', 'turn:us-0.turn.peerjs.com:3478'], username: 'peerjs', credential: 'peerjsp' },
  ] } };

  function openP2P({ name, code, onMessage, onClose, onError }) {
    let peer, dead = false, joined = false, local = null, conn = null, beat, timeout, relay = null, out = null;
    const links = new Set(), relays = [];
    const close = () => {
      dead = true;
      clearInterval(beat);
      clearTimeout(timeout);
      if (local) local.close();
      if (out) out({ t: 'bye' });
      relays.forEach((r) => r.close());
      if (relay) relay.close();
      if (peer) peer.destroy();
    };
    const fail = (text) => { if (!dead) { close(); onError(text); } };
    const lost = () => { if (!dead) { close(); onClose(); } };
    // The broker link can drop when a phone switches apps; players already connected are unaffected.
    const keepListed = () => peer.on('disconnected', () => setTimeout(() => !dead && !peer.destroyed && peer.reconnect(), 1000));

    function hostRoom(tries) {
      const roomCode = newCode();
      peer = new Peer(PREFIX + roomCode, ICE);
      keepListed();
      peer.on('error', (e) => {
        if (joined) return;
        if (e.type === 'unavailable-id' && tries < 5) { peer.destroy(); return hostRoom(tries + 1); }
        fail('Could not create a room. Check your internet and try again.');
      });
      peer.once('open', () => {
        if (joined) return;
        joined = true;
        const room = Room.create(roomCode);
        const me = room.connect({ send: (m) => queueMicrotask(() => !dead && onMessage(m)) });
        local = { send: (m) => me.message(m), close: () => links.forEach((l) => l.conn.close()) };
        const addLink = (c) => {
          const link = { conn: c, seen: Date.now() };
          link.player = room.connect({ send: (m) => c.open && c.send(m) });
          link.drop = () => { if (links.delete(link)) { link.player.close(); c.close(); } };
          links.add(link);
          return link;
        };
        // Players who can't connect directly come in through the relay.
        Relay.BROKERS.forEach((b) => {
          const byId = new Map(), r = Relay.open({ brokers: [b], onReady() {}, onClose() {}, onMessage(t, d) {
            if (!d || typeof d.from !== 'string' || d.from.length > 20 || !d.m || JSON.stringify(d).length > 1024) return;
            let link = byId.get(d.from);
            if (link && !links.has(link)) link = null;
            if (!link) {
              if (d.m.t !== 'join') return;
              const to = TOPIC + roomCode + '/c/' + d.from;
              link = addLink({ open: true, send: (m) => r.pub(to, m), close() { if (this.open) { this.open = false; r.pub(to, { t: 'bye' }); } } });
              byId.set(d.from, link);
            }
            link.seen = Date.now();
            if (d.m.t === 'bye') link.drop();
            else if (d.m.t !== 'ping') link.player.message(d.m);
          } });
          r.sub(TOPIC + roomCode + '/h');
          relays.push(r);
        });
        peer.on('connection', (c) => {
          const link = { conn: c, seen: Date.now() };
          link.player = room.connect({ send: (m) => c.open && c.send(m) });
          link.drop = () => { if (links.delete(link)) { link.player.close(); c.close(); } };
          c.on('open', () => { link.seen = Date.now(); links.add(link); });
          c.on('data', (m) => {
            link.seen = Date.now();
            if (m && m.t !== 'ping' && JSON.stringify(m).length < 1024) link.player.message(m);
          });
          c.on('close', link.drop);
          c.on('error', link.drop);
        });
        beat = setInterval(() => links.forEach((l) => {
          if (Date.now() - l.seen > SILENT) l.drop();
          else if (l.conn.open) l.conn.send({ t: 'ping' });
        }), BEAT);
        local.send({ t: 'join', name });
      });
    }

    function joinRoom() {
      let seen = Date.now();
      const connected = (send) => {
        joined = true;
        out = send;
        clearTimeout(timeout);
        seen = Date.now();
        beat = setInterval(() => (Date.now() - seen > SILENT ? lost() : send({ t: 'ping' })), BEAT);
      };
      const got = (m) => {
        seen = Date.now();
        if (dead || !m) return;
        if (m.t === 'bye') lost();
        else if (m.t !== 'ping') onMessage(m);
      };

      // A direct link failed or is too slow (different networks, mobile data): go through the relay.
      function useRelay() {
        if (relay || joined || dead) return;
        clearTimeout(timeout);
        const me = Math.random().toString(36).slice(2, 12);
        const to = (m) => relay.pub(TOPIC + code + '/h', { from: me, m });
        relay = Relay.open({
          onReady: () => to({ t: 'join', name }),
          onMessage: (t, m) => {
            if (!joined) { if (conn) conn.close(); if (peer) peer.destroy(); connected(to); }
            got(m);
          },
          onClose: () => (joined ? lost() : fail('Could not connect. Check your internet and try again.')),
        });
        relay.sub(TOPIC + code + '/c/' + me);
        timeout = setTimeout(() => !joined && fail('Could not reach that room. Check the code, or ask the host to reopen the game.'), RELAY_WAIT);
      }

      peer = new Peer(ICE);
      keepListed();
      peer.on('error', (e) => {
        if (joined || relay) return;
        if (e.type === 'peer-unavailable') fail('No room with that code.');
        else useRelay();
      });
      timeout = setTimeout(useRelay, DIRECT_WAIT);
      peer.once('open', () => {
        conn = peer.connect(PREFIX + code, { reliable: true, serialization: 'json' });
        conn.on('open', () => {
          if (joined || dead) return conn.close();
          if (relay) { relay.close(); relay = null; }
          connected((m) => conn.open && conn.send(m));
          conn.send({ t: 'join', name });
        });
        conn.on('data', (m) => { if (out && !relay) got(m); });
        conn.on('close', () => { if (out && !relay) lost(); });
      });
    }

    if (code) joinRoom();
    else hostRoom(0);
    addEventListener('pagehide', close, { once: true });
    return { send: (m) => { if (local) local.send(m); else if (out) out(m); }, close };
  }

  // Main path: a game server close to the players. Falls back to peer-to-peer if it can't be reached.
  const SERVER = 'wss://__SERVER__';
  function open(opts) {
    const { name, onMessage, onClose, onError } = opts;
    let ws, dead = false, joined = false, beat, seen = 0, fallback = null, tries = 0;
    const close = () => { dead = true; clearInterval(beat); if (ws) ws.close(); if (fallback) fallback.close(); };
    const send = (m) => ws && ws.readyState === 1 && ws.send(JSON.stringify(m));
    const toP2P = () => { if (dead || joined || fallback) return; if (ws) { ws.onclose = null; ws.close(); } fallback = openP2P(opts); };
    function connect() {
      const code = opts.code || newCode();
      ws = new WebSocket(SERVER + '/?room=' + code + (opts.code ? '' : '&create=1'));
      const wait = setTimeout(toP2P, 5000);
      ws.onopen = () => { clearTimeout(wait); send({ t: 'join', name }); };
      ws.onmessage = (e) => {
        let m; try { m = JSON.parse(e.data); } catch (err) { return; }
        seen = Date.now();
        if (m.t === 'taken' && tries++ < 5) { ws.onclose = null; return connect(); }
        if (m.t === 'error' && !joined) { dead = true; return onError(m.text); }
        if (!joined && m.t === 'you') {
          joined = true;
          beat = setInterval(() => { if (Date.now() - seen > 30000) { close(); onClose(); } else send({ t: 'ping' }); }, 3000);
        }
        if (m.t !== 'ping') onMessage(m);
      };
      ws.onclose = () => { clearTimeout(wait); if (dead) return; if (joined) { close(); onClose(); } else toP2P(); };
    }
    if (SERVER.includes('__')) fallback = openP2P(opts); else connect();
    addEventListener('pagehide', close, { once: true });
    return { send: (m) => (fallback ? fallback.send(m) : send(m)), close };
  }

  return { open };
})();
