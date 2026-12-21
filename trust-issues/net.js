// Peer-to-peer connection. PeerJS's free service only introduces the players to each other.
const Net = (() => {
  const PREFIX = 'chandulabs-trustissues-';
  const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ';
  const newCode = () => Array.from({ length: 4 }, () => LETTERS[Math.floor(Math.random() * LETTERS.length)]).join('');
  const BEAT = 3000, SILENT = 30000;

  function open({ name, code, onMessage, onClose, onError }) {
    let peer, dead = false, joined = false, local = null, conn = null, beat, timeout;
    const links = new Set();
    const close = () => {
      dead = true;
      clearInterval(beat);
      clearTimeout(timeout);
      if (local) local.close();
      if (peer) peer.destroy();
    };
    const fail = (text) => { if (!dead) { close(); onError(text); } };
    const lost = () => { if (!dead) { close(); onClose(); } };
    // The broker link can drop when a phone switches apps; players already connected are unaffected.
    const keepListed = () => peer.on('disconnected', () => setTimeout(() => !dead && !peer.destroyed && peer.reconnect(), 1000));

    function hostRoom(tries) {
      const roomCode = newCode();
      peer = new Peer(PREFIX + roomCode);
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
      peer = new Peer();
      keepListed();
      peer.on('error', (e) => {
        if (joined) return;
        fail(e.type === 'peer-unavailable' ? 'No room with that code.' : 'Could not connect. Check your internet and try again.');
      });
      timeout = setTimeout(() => !joined && fail('Could not reach that room. Try the same Wi-Fi as the host.'), 20000);
      peer.once('open', () => {
        conn = peer.connect(PREFIX + code, { reliable: true, serialization: 'json' });
        conn.on('open', () => {
          joined = true;
          seen = Date.now();
          conn.send({ t: 'join', name });
          beat = setInterval(() => {
            if (Date.now() - seen > SILENT) lost();
            else if (conn.open) conn.send({ t: 'ping' });
          }, BEAT);
        });
        conn.on('data', (m) => { seen = Date.now(); if (!dead && m && m.t !== 'ping') onMessage(m); });
        conn.on('close', lost);
      });
    }

    if (code) joinRoom();
    else hostRoom(0);
    addEventListener('pagehide', close, { once: true });
    return { send: (m) => { if (local) local.send(m); else if (conn && conn.open) conn.send(m); }, close };
  }

  return { open };
})();
