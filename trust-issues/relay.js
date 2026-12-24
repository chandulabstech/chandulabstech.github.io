// Backup link for when a direct peer-to-peer link can't be made (mobile data, strict routers).
// Messages go through a free public MQTT broker over a secure WebSocket.
const Relay = (() => {
  const BROKERS = ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt'];
  const enc = new TextEncoder(), dec = new TextDecoder();
  const str = (s) => { const b = enc.encode(s); return [b.length >> 8, b.length & 255, ...b]; };
  const len = (n) => { const out = []; do { let d = n % 128; n = Math.floor(n / 128); if (n) d |= 128; out.push(d); } while (n); return out; };
  const packet = (type, body) => new Uint8Array([type, ...len(body.length), ...body]);

  // onMessage(topic, object). Calls onReady once connected, onClose if it drops or can't connect.
  function open({ onReady, onMessage, onClose, brokers = BROKERS }) {
    let ws, ready = false, dead = false, ping, id = 1, buf = new Uint8Array(0);
    const subs = [];
    const raw = (p) => ws && ws.readyState === 1 && ws.send(p);
    const sub = (topic) => {
      subs.push(topic);
      if (ready) raw(packet(0x82, [0, id++ & 255 || 1, ...str(topic), 0]));
    };
    const pub = (topic, obj) => ready && raw(packet(0x30, [...str(topic), ...enc.encode(JSON.stringify(obj))]));
    const close = () => {
      if (dead) return;
      dead = true;
      clearInterval(ping);
      if (ws) { try { raw(new Uint8Array([0xe0, 0])); ws.close(); } catch (e) {} }
    };

    function read() {
      while (buf.length >= 2) {
        let n = 0, mul = 1, i = 1, b;
        do { if (i >= buf.length) return; b = buf[i++]; n += (b & 127) * mul; mul *= 128; } while (b & 128);
        if (buf.length < i + n) return;
        const type = buf[0] >> 4, qos = (buf[0] >> 1) & 3, body = buf.slice(i, i + n);
        buf = buf.slice(i + n);
        if (type === 2) {
          if (body[1] !== 0) return fail();
          ready = true;
          subs.splice(0).forEach(sub);
          ping = setInterval(() => raw(new Uint8Array([0xc0, 0])), 25000);
          onReady();
        } else if (type === 3) {
          const tl = (body[0] << 8) | body[1];
          const topic = dec.decode(body.subarray(2, 2 + tl));
          try { onMessage(topic, JSON.parse(dec.decode(body.subarray(2 + tl + (qos ? 2 : 0))))); } catch (e) {}
        }
      }
    }

    function fail() { if (!dead) { close(); onClose(); } }

    function connect(n) {
      if (dead) return;
      ws = new WebSocket(brokers[n], ['mqtt']);
      ws.binaryType = 'arraybuffer';
      let opened = false;
      const giveUp = setTimeout(() => !opened && ws.close(), 6000);
      ws.onopen = () => {
        opened = true;
        clearTimeout(giveUp);
        const cid = 'ti' + Math.random().toString(36).slice(2, 12);
        raw(packet(0x10, [...str('MQTT'), 4, 2, 0, 60, ...str(cid)]));
      };
      ws.onmessage = (e) => {
        const add = new Uint8Array(e.data), next = new Uint8Array(buf.length + add.length);
        next.set(buf); next.set(add, buf.length); buf = next;
        read();
      };
      ws.onclose = () => {
        clearTimeout(giveUp);
        if (dead) return;
        if (!ready && n + 1 < brokers.length) return connect(n + 1);
        fail();
      };
    }

    connect(0);
    return { sub, pub, close };
  }

  return { open, BROKERS };
})();
