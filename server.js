const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 3000;
const QIANJUN_PATH = path.join(__dirname, 'public', 'index.html');
const NAILONG_PATH = path.join(__dirname, 'public', 'nailong.html');

const server = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0].toLowerCase();

  if (urlPath === '/health') {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('OK');
    return;
  }

  const targetFile = (urlPath === '/nailong' || urlPath === '/nailong/')
    ? NAILONG_PATH
    : QIANJUN_PATH;

  fs.readFile(targetFile, (err, data) => {
    if (err) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Failed to load game page');
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(data);
  });
});

// Shared WebSocket 4-digit room relay
const wss = new WebSocketServer({ server, path: '/ws' });
const rooms = new Map();

function genRoomCode() {
  for (let i = 0; i < 100; i++) {
    const code = String(Math.floor(1000 + Math.random() * 9000));
    if (!rooms.has(code)) return code;
  }
  return String(Math.floor(10000 + Math.random() * 90000));
}

function sendJSON(ws, obj) {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj));
}

function cleanupSocket(ws) {
  const code = ws.roomCode;
  if (!code || !rooms.has(code)) return;
  const room = rooms.get(code);
  const other = ws.role === 'host' ? room.guest : room.host;
  sendJSON(other, { t: 'peer_left' });
  if (other) {
    other.roomCode = null;
    other.role = null;
  }
  rooms.delete(code);
}

wss.on('connection', (ws) => {
  if (ws._socket && ws._socket.setNoDelay) ws._socket.setNoDelay(true);
  ws.isAlive = true;
  ws.roomCode = null;
  ws.role = null;

  ws.on('pong', () => { ws.isAlive = true; });

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch { return; }

    if (msg.t === 'create_room') {
      cleanupSocket(ws);
      const code = genRoomCode();
      rooms.set(code, { host: ws, guest: null, createdAt: Date.now() });
      ws.roomCode = code;
      ws.role = 'host';
      sendJSON(ws, { t: 'room_created', code });
      return;
    }

    if (msg.t === 'join_room') {
      const code = String(msg.code || '').trim();
      const room = rooms.get(code);
      if (!room) {
        sendJSON(ws, { t: 'room_error', msg: `房间 ${code} 不存在，请检查 4 位房间号` });
        return;
      }
      if (room.guest) {
        sendJSON(ws, { t: 'room_error', msg: `房间 ${code} 已满，请换一个房间` });
        return;
      }
      cleanupSocket(ws);
      room.guest = ws;
      ws.roomCode = code;
      ws.role = 'guest';
      sendJSON(room.host, { t: 'room_ready', role: 'host', code });
      sendJSON(room.guest, { t: 'room_ready', role: 'guest', code });
      return;
    }

    if (msg.t === 'leave_room') {
      cleanupSocket(ws);
      return;
    }

    const room = ws.roomCode ? rooms.get(ws.roomCode) : null;
    if (!room) return;
    const peer = ws.role === 'host' ? room.guest : room.host;
    if (peer && peer.readyState === 1) peer.send(raw.toString());
  });

  ws.on('close', () => cleanupSocket(ws));
  ws.on('error', () => cleanupSocket(ws));
});

setInterval(() => {
  wss.clients.forEach((ws) => {
    if (!ws.isAlive) return ws.terminate();
    ws.isAlive = false;
    ws.ping();
  });
}, 25000);

function getLanIPs() {
  const ips = [];
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) ips.push(net.address);
    }
  }
  return ips;
}

server.listen(PORT, '0.0.0.0', () => {
  console.log(`\n🏓 乒乓球双版本联机服务已启动！`);
  console.log(`   钱军版: http://localhost:${PORT}/`);
  console.log(`   奶龙版: http://localhost:${PORT}/nailong`);
  getLanIPs().forEach((ip) => {
    console.log(`   局域网钱军版: http://${ip}:${PORT}/`);
    console.log(`   局域网奶龙版: http://${ip}:${PORT}/nailong`);
  });
  console.log('');
});
