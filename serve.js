// 契约战域 · 像素战术版（Contract Warzone）· 静态文件 + WebSocket 联机服务
// 作者：yuan
// 许可：MIT，见仓库根目录的 LICENSE；引用或转载请保留本署名与许可声明
// 用法：node serve.js [端口，默认 5173] [监听地址，默认 0.0.0.0]
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const zlib = require("zlib");
const { performance } = require("perf_hooks");

const rootDir = path.resolve(__dirname);
const port = Number(process.argv[2] || process.env.PORT || 5173);
const host = String(process.argv[3] || process.env.HOST || "0.0.0.0");
const MAX_CLIENTS = 64;
const MAX_ROOMS = 16;
const MAX_FRAME_BYTES = 65536;

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
};

const FALLBACK_AGENTS = {
  jett: "捷风",
  phoenix: "不死鸟",
  raze: "雷兹",
  sage: "贤者",
  killjoy: "奇乐",
  sova: "猎枭",
  omen: "幽影",
  brimstone: "炼狱",
  reyna: "芮娜",
  viper: "蝰蛇",
  cypher: "零",
  breach: "铁臂",
  skye: "斯凯",
  yoru: "夜露",
  astra: "星礈",
  kayo: "K/O",
  chamber: "尚勃勒",
  neon: "霓虹",
  fade: "黑梦",
  harbor: "海神",
  gekko: "盖可",
  deadlock: "钢锁",
  iso: "壹决",
  clove: "暮蝶",
  vyse: "维斯",
  tejo: "钛狐",
  waylay: "幻棱",
  veto: "禁盾",
  miks: "迷核",
};

let AGENT_MAP = { ...FALLBACK_AGENTS };
try {
  const agentsPath = path.join(rootDir, "reference", "data", "agents.json");
  if (fs.existsSync(agentsPath)) {
    const raw = JSON.parse(fs.readFileSync(agentsPath, "utf8"));
    if (raw && raw.agents && typeof raw.agents === "object") {
      const loaded = {};
      for (const [id, info] of Object.entries(raw.agents)) {
        if (info && info.name) loaded[id] = info.name;
      }
      if (Object.keys(loaded).length > 0) AGENT_MAP = loaded;
    }
  }
} catch {}

const AGENT_IDS = Object.keys(AGENT_MAP);
const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function agentName(id) {
  return AGENT_MAP[id] || id || "特工";
}

function cleanName(val, fallback = "玩家") {
  const s = String(val ?? "")
    .replace(/[\u0000-\u001f\u007f<>]/g, "")
    .trim()
    .slice(0, 16);
  return s || fallback;
}

const clients = new Set();
const rooms = new Map();
let nextClientId = 1;
let nextBotId = -1;

function countInMatch() {
  let total = 0;
  for (const room of rooms.values()) {
    if (room.playing) total += room.clients.size;
  }
  return total;
}

function wsSendFrame(socket, opcode, payloadBuf) {
  if (!socket || socket.destroyed || !socket.writable) return false;
  const len = payloadBuf.length;
  let header;
  if (len < 126) {
    header = Buffer.allocUnsafe(2);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.allocUnsafe(4);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.allocUnsafe(10);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  try {
    socket.write(Buffer.concat([header, payloadBuf]));
    return true;
  } catch {
    return false;
  }
}

function wsSend(client, obj) {
  if (!client || !client.socket || client.socket.destroyed) return false;
  const payload = Buffer.from(JSON.stringify(obj), "utf8");
  return wsSendFrame(client.socket, 0x1, payload);
}

function generateRoomCode() {
  for (let attempt = 0; attempt < 200; attempt++) {
    let code = "";
    for (let i = 0; i < 5; i++) {
      code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
    }
    if (!rooms.has(code)) return code;
  }
  return String(Date.now()).slice(-5);
}

function pickFreeAgent(room, team, excludeId = null) {
  const used = new Set(
    room.seats.filter((s) => s.team === team && s.id !== excludeId && s.agent).map((s) => s.agent)
  );
  const avail = AGENT_IDS.filter((id) => !used.has(id));
  const pool = avail.length > 0 ? avail : AGENT_IDS;
  return pool[Math.floor(Math.random() * pool.length)];
}

function serializeRoom(room) {
  return {
    code: room.code,
    hostId: room.hostId,
    map: room.map,
    roundsToWin: room.roundsToWin,
    difficulty: room.difficulty,
    playing: room.playing,
    seats: room.seats.map((s) => ({
      id: s.id,
      name: s.name,
      team: s.team,
      agent: s.agent,
      host: !!s.host,
      isBot: !!s.isBot,
    })),
  };
}

function broadcastRoom(room) {
  const payload = { t: "room", ...serializeRoom(room) };
  for (const c of room.clients) wsSend(c, payload);
}

function sysChat(room, text) {
  const payload = { t: "chat", id: null, name: "", team: "spec", text, to: "all", sys: true };
  for (const c of room.clients) wsSend(c, payload);
}

function getClientSeat(room, clientId) {
  return room.seats.find((s) => !s.isBot && s.id === clientId) || null;
}

function getHostClient(room) {
  for (const c of room.clients) {
    if (c.id === room.hostId) return c;
  }
  return null;
}

function removeClientFromRoom(client) {
  const room = client.room;
  if (!room) return;
  client.room = null;
  room.clients.delete(client);
  const leftActorId = room.playing && room.seatToActor && room.seatToActor.has(client.id) ? room.seatToActor.get(client.id) : -1;
  const idx = room.seats.findIndex((s) => !s.isBot && s.id === client.id);
  const removedName = idx >= 0 ? room.seats[idx].name : client.name;
  if (idx >= 0) room.seats.splice(idx, 1);

  if (room.clients.size === 0) {
    rooms.delete(room.code);
    return;
  }

  if (room.hostId === client.id) {
    const nextHuman = room.seats.find((s) => !s.isBot);
    if (nextHuman) {
      room.hostId = nextHuman.id;
      nextHuman.host = true;
      if (room.playing) {
        room.playing = false;
        for (const c of room.clients) wsSend(c, { t: "end", result: "atk" });
      }
      sysChat(room, `${removedName} 离开，${nextHuman.name} 成为新房主`);
    } else {
      rooms.delete(room.code);
      return;
    }
  } else {
    if (room.playing && leftActorId >= 0) {
      const hostClient = getHostClient(room);
      if (hostClient) wsSend(hostClient, { t: "peerLeft", actorId: leftActorId });
    }
    sysChat(room, `${removedName} 离开了房间`);
  }
  broadcastRoom(room);
}

function teamCount(room, team) {
  let n = 0;
  for (const s of room.seats) {
    if (s.team === team) n++;
  }
  return n;
}

function handleLobbyOp(client, msg) {
  const room = client.room;
  if (!room) return;
  const seat = getClientSeat(room, client.id);
  const isHost = room.hostId === client.id;
  const op = msg.op;

  if (op === "team") {
    if (!seat || room.playing) return;
    const target = msg.team === "atk" || msg.team === "def" || msg.team === "spec" ? msg.team : null;
    if (!target || seat.team === target) return;
    const cap = target === "spec" ? 4 : 5;
    if (teamCount(room, target) >= cap) {
      wsSend(client, { t: "err", msg: "目标阵营已满员" });
      return;
    }
    seat.team = target;
    if (target !== "spec") {
      const clash = room.seats.some((s) => s !== seat && s.team === target && s.agent === seat.agent);
      if (clash || !seat.agent) seat.agent = pickFreeAgent(room, target, seat.id);
    }
    broadcastRoom(room);
    return;
  }

  if (op === "agent") {
    if (!seat || room.playing) return;
    const ag = msg.agent;
    if (!AGENT_MAP[ag]) return;
    const humanClash = room.seats.find((s) => !s.isBot && s !== seat && s.team === seat.team && s.agent === ag);
    if (humanClash) {
      wsSend(client, { t: "err", msg: "同队已有玩家选择该特工" });
      return;
    }
    const botClash = room.seats.find((s) => s.isBot && s.team === seat.team && s.agent === ag);
    if (botClash) {
      botClash.agent = pickFreeAgent(room, seat.team, seat.id);
      botClash.name = agentName(botClash.agent);
    }
    seat.agent = ag;
    broadcastRoom(room);
    return;
  }

  if (op === "nick") {
    const newName = cleanName(msg.name, "");
    if (!newName) return;
    client.name = newName;
    if (seat) seat.name = newName;
    broadcastRoom(room);
    return;
  }

  if (!isHost) return;

  if (op === "addBot") {
    if (room.playing) return;
    const team = msg.team === "atk" || msg.team === "def" ? msg.team : null;
    if (!team || teamCount(room, team) >= 5) return;
    const ag = pickFreeAgent(room, team);
    room.seats.push({
      id: nextBotId--,
      name: agentName(ag),
      team,
      agent: ag,
      host: false,
      isBot: true,
    });
    broadcastRoom(room);
    return;
  }

  if (op === "bot") {
    if (room.playing) return;
    const idx = room.seats.findIndex((s) => s.isBot && s.id === msg.id);
    if (idx >= 0) {
      room.seats.splice(idx, 1);
      broadcastRoom(room);
    }
    return;
  }

  if (op === "map") {
    if (room.playing || typeof msg.map !== "string") return;
    room.map = msg.map;
    broadcastRoom(room);
    return;
  }

  if (op === "rounds") {
    if (room.playing) return;
    const n = Number(msg.n);
    if ([4, 7, 13].includes(n)) {
      room.roundsToWin = n;
      broadcastRoom(room);
    }
    return;
  }

  if (op === "diff") {
    if (room.playing) return;
    if (["easy", "normal", "hard", "brutal"].includes(msg.difficulty)) {
      room.difficulty = msg.difficulty;
      broadcastRoom(room);
    }
    return;
  }

  if (op === "start") {
    if (room.playing) return;
    const buildSide = (team) => {
      const list = room.seats.filter((s) => s.team === team).slice(0, 5).map((s) => ({ ...s }));
      const used = new Set(list.map((s) => s.agent));
      while (list.length < 5) {
        const avail = AGENT_IDS.filter((id) => !used.has(id));
        const pool = avail.length > 0 ? avail : AGENT_IDS;
        const ag = pool[Math.floor(Math.random() * pool.length)];
        used.add(ag);
        list.push({
          id: nextBotId--,
          name: agentName(ag),
          team,
          agent: ag,
          host: false,
          isBot: true,
        });
      }
      return list;
    };

    const atk5 = buildSide("atk");
    const def5 = buildSide("def");
    const roster = [...atk5, ...def5];

    room.seatToActor = new Map();
    roster.forEach((s, idx) => {
      if (!s.isBot) room.seatToActor.set(s.id, idx);
    });
    for (const s of room.seats) {
      if (!s.isBot && s.team === "spec") room.seatToActor.set(s.id, -1);
    }

    const humanCount = room.clients.size;
    room.playing = true;
    broadcastRoom(room);

    for (const c of room.clients) {
      const you = room.seatToActor.has(c.id) ? room.seatToActor.get(c.id) : -1;
      wsSend(c, {
        t: "start",
        map: room.map,
        roundsToWin: room.roundsToWin,
        difficulty: room.difficulty,
        you,
        isHost: c.id === room.hostId,
        humanCount,
        actors: roster.map((s, idx) => ({
          id: idx,
          name: s.name,
          agent: s.agent || "jett",
          team: s.team,
          isBot: !!s.isBot,
          isMe: !s.isBot && s.id === c.id,
        })),
      });
    }
  }
}

function handleMsg(client, msg) {
  if (!msg || typeof msg.t !== "string") return;

  switch (msg.t) {
    case "ping": {
      wsSend(client, { t: "pong", c: msg.c, s: performance.now() / 1000 });
      break;
    }
    case "hello": {
      client.name = cleanName(msg.name, "玩家");
      wsSend(client, { t: "welcome", id: client.id, name: client.name });
      break;
    }
    case "create": {
      if (rooms.size >= MAX_ROOMS && !client.room) {
        wsSend(client, { t: "err", msg: "服务器房间数量已达上限，请稍后再试" });
        return;
      }
      removeClientFromRoom(client);
      const code = generateRoomCode();
      const name = cleanName(msg.name || client.name, "玩家");
      client.name = name;
      const room = {
        code,
        hostId: client.id,
        map: typeof msg.map === "string" ? msg.map : "ascent",
        roundsToWin: Number(msg.roundsToWin) || 7,
        difficulty: "normal",
        playing: false,
        seats: [
          {
            id: client.id,
            name,
            team: "atk",
            agent: "jett",
            host: true,
            isBot: false,
          },
        ],
        clients: new Set([client]),
        seatToActor: new Map(),
      };
      rooms.set(code, room);
      client.room = room;
      broadcastRoom(room);
      sysChat(room, `${name} 创建了房间 ${code}`);
      break;
    }
    case "join": {
      const code = String(msg.code || "").trim().toUpperCase();
      const room = rooms.get(code);
      if (!room) {
        wsSend(client, { t: "err", msg: "房间不存在或已解散" });
        return;
      }
      if (room.playing) {
        wsSend(client, { t: "err", msg: "该房间对局已开始" });
        return;
      }
      let team = null;
      if (teamCount(room, "atk") < 5) team = "atk";
      else if (teamCount(room, "def") < 5) team = "def";
      else if (teamCount(room, "spec") < 4) team = "spec";
      if (!team) {
        wsSend(client, { t: "err", msg: "房间已满" });
        return;
      }
      removeClientFromRoom(client);
      const name = cleanName(msg.name || client.name, "玩家");
      client.name = name;
      const ag = team === "spec" ? null : pickFreeAgent(room, team);
      room.seats.push({
        id: client.id,
        name,
        team,
        agent: ag,
        host: false,
        isBot: false,
      });
      room.clients.add(client);
      client.room = room;
      broadcastRoom(room);
      sysChat(room, `${name} 加入了房间`);
      break;
    }
    case "leave": {
      removeClientFromRoom(client);
      break;
    }
    case "leaveMatch": {
      const room = client.room;
      if (!room) return;
      if (room.hostId === client.id && room.playing) {
        room.playing = false;
        for (const c of room.clients) {
          if (c !== client) wsSend(c, { t: "end", result: "atk" });
        }
        broadcastRoom(room);
      }
      break;
    }
    case "chat": {
      const room = client.room;
      if (!room) return;
      const seat = getClientSeat(room, client.id);
      const senderTeam = seat ? seat.team : "spec";
      const to = msg.to === "team" ? "team" : "all";
      const text = String(msg.text ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 120);
      if (!text) return;
      const out = {
        t: "chat",
        id: client.id,
        name: seat ? seat.name : client.name,
        team: senderTeam,
        text,
        to,
        sys: false,
      };
      for (const c of room.clients) {
        if (to === "team") {
          const cs = getClientSeat(room, c.id);
          if ((cs ? cs.team : "spec") !== senderTeam) continue;
        }
        wsSend(c, out);
      }
      break;
    }
    case "lobby": {
      handleLobbyOp(client, msg);
      break;
    }
    case "hostSnap": {
      const room = client.room;
      if (!room || !room.playing || client.id !== room.hostId) return;
      const s = performance.now() / 1000;
      const out = { t: "snap", s, m: msg.m, a: msg.a, e: msg.e || [] };
      for (const c of room.clients) {
        if (c !== client) wsSend(c, out);
      }
      break;
    }
    case "hostCast": {
      const room = client.room;
      if (!room || !room.playing || client.id !== room.hostId) return;
      const out = { t: "cast", id: msg.id, slot: msg.slot, opts: msg.opts };
      for (const c of room.clients) {
        if (c !== client) wsSend(c, out);
      }
      break;
    }
    case "hostEnd": {
      const room = client.room;
      if (!room || !room.playing || client.id !== room.hostId) return;
      room.playing = false;
      const out = { t: "end", result: msg.result };
      for (const c of room.clients) {
        if (c !== client) wsSend(c, out);
      }
      broadcastRoom(room);
      break;
    }
    case "state": {
      const room = client.room;
      if (!room || !room.playing || client.id === room.hostId) return;
      const actorId = room.seatToActor.get(client.id);
      if (actorId == null || actorId < 0) return;
      const host = getHostClient(room);
      if (host) wsSend(host, { t: "peerState", actorId, state: msg });
      break;
    }
    case "act": {
      const room = client.room;
      if (!room || !room.playing || client.id === room.hostId) return;
      const actorId = room.seatToActor.get(client.id);
      if (actorId == null || actorId < 0) return;
      const host = getHostClient(room);
      if (host) wsSend(host, { t: "peerAct", actorId, act: msg });
      break;
    }
  }
}

const COMPRESSIBLE = new Set([".html", ".js", ".mjs", ".css", ".json", ".svg"]);
const fileCache = new Map();

function getCachedAsset(file, ext, stat) {
  const mtime = Math.floor(stat.mtimeMs);
  const etag = `W/"${stat.size}-${mtime}"`;
  const hit = fileCache.get(file);
  if (hit && hit.etag === etag) return hit;
  const raw = fs.readFileSync(file);
  const gzip = COMPRESSIBLE.has(ext) ? zlib.gzipSync(raw, { level: 6 }) : null;
  const entry = { etag, raw, gzip };
  fileCache.set(file, entry);
  return entry;
}

const server = http.createServer((req, res) => {
  const rel = decodeURIComponent((req.url || "/").split("?")[0]);
  if (rel === "/status") {
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
    res.end(
      JSON.stringify({
        ok: true,
        totals: {
          humans: clients.size,
          rooms: rooms.size,
          inMatch: countInMatch(),
        },
      })
    );
    return;
  }
  const target = rel === "/" ? "/index.html" : rel.endsWith("/") ? rel + "index.html" : rel;
  const file = path.resolve(rootDir, "." + target);
  let stat = null;
  try {
    if (req.method === "GET" && file.startsWith(rootDir + path.sep)) stat = fs.statSync(file);
  } catch {}
  if (!stat || !stat.isFile()) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("404 Not Found");
    return;
  }
  const ext = path.extname(file).toLowerCase();
  const asset = getCachedAsset(file, ext, stat);
  if (req.headers["if-none-match"] === asset.etag) {
    res.writeHead(304, { ETag: asset.etag, "Cache-Control": "no-cache" });
    res.end();
    return;
  }
  const acceptEnc = String(req.headers["accept-encoding"] || "");
  const useGzip = !!(asset.gzip && /\bgzip\b/i.test(acceptEnc));
  const body = useGzip ? asset.gzip : asset.raw;
  const headers = {
    "Content-Type": mimeTypes[ext] || "application/octet-stream",
    "Cache-Control": "no-cache",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "SAMEORIGIN",
    ETag: asset.etag,
    "Content-Length": body.length,
  };
  if (asset.gzip) headers["Vary"] = "Accept-Encoding";
  if (useGzip) headers["Content-Encoding"] = "gzip";
  res.writeHead(200, headers);
  res.end(body);
});

server.on("upgrade", (req, socket, head) => {
  if (clients.size >= MAX_CLIENTS) {
    socket.write("HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n");
    socket.destroy();
    return;
  }
  const key = req.headers["sec-websocket-key"];
  if (!key) {
    socket.destroy();
    return;
  }
  const accept = crypto
    .createHash("sha1")
    .update(key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11")
    .digest("base64");
  socket.write(
    "HTTP/1.1 101 Switching Protocols\r\n" +
      "Upgrade: websocket\r\n" +
      "Connection: Upgrade\r\n" +
      `Sec-WebSocket-Accept: ${accept}\r\n` +
      "\r\n"
  );
  socket.setNoDelay(true);

  const client = {
    id: nextClientId++,
    name: "玩家",
    socket,
    room: null,
  };
  clients.add(client);

  let buf = Buffer.alloc(0);
  let fragChunks = [];
  let fragBytes = 0;
  let fragOpcode = 0;

  const processData = (chunk) => {
    if (!chunk || chunk.length === 0) return;
    if (buf.length + chunk.length > MAX_FRAME_BYTES * 2) {
      socket.destroy();
      return;
    }
    buf = buf.length === 0 ? chunk : Buffer.concat([buf, chunk]);

    while (buf.length >= 2) {
      const b0 = buf[0];
      const b1 = buf[1];
      const fin = (b0 & 0x80) !== 0;
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let len = b1 & 0x7f;
      let offset = 2;

      if (len === 126) {
        if (buf.length < 4) return;
        len = buf.readUInt16BE(2);
        offset = 4;
      } else if (len === 127) {
        if (buf.length < 10) return;
        len = Number(buf.readBigUInt64BE(2));
        offset = 10;
      }
      if (len > MAX_FRAME_BYTES) {
        socket.destroy();
        return;
      }

      const maskLen = masked ? 4 : 0;
      if (buf.length < offset + maskLen + len) return;

      let maskKey = null;
      if (masked) {
        maskKey = buf.subarray(offset, offset + 4);
        offset += 4;
      }

      const payload = Buffer.from(buf.subarray(offset, offset + len));
      buf = buf.subarray(offset + len);

      if (masked && maskKey) {
        for (let i = 0; i < payload.length; i++) {
          payload[i] ^= maskKey[i & 3];
        }
      }

      if (opcode === 0x8) {
        try {
          wsSendFrame(socket, 0x8, Buffer.alloc(0));
        } catch {}
        socket.end();
        return;
      }
      if (opcode === 0x9) {
        wsSendFrame(socket, 0xa, payload);
        continue;
      }
      if (opcode === 0xa) {
        continue;
      }

      if (opcode !== 0x0) {
        fragOpcode = opcode;
        fragChunks = [payload];
        fragBytes = payload.length;
      } else {
        fragBytes += payload.length;
        if (fragBytes > MAX_FRAME_BYTES) {
          socket.destroy();
          return;
        }
        fragChunks.push(payload);
      }

      if (fin) {
        const full = fragChunks.length === 1 ? fragChunks[0] : Buffer.concat(fragChunks);
        const op = fragOpcode;
        fragChunks = [];
        fragBytes = 0;
        fragOpcode = 0;
        if (op === 0x1) {
          try {
            const msg = JSON.parse(full.toString("utf8"));
            handleMsg(client, msg);
          } catch {}
        }
      }
    }
  };

  if (head && head.length > 0) processData(head);
  socket.on("data", processData);

  const cleanup = () => {
    clients.delete(client);
    removeClientFromRoom(client);
  };
  socket.on("close", cleanup);
  socket.on("error", () => {
    cleanup();
    try {
      socket.destroy();
    } catch {}
  });
});

server.listen(port, host, () => {
  console.log(`ContractWarzone Pixel-Tactical Edition (HTTP + WS) running at http://${host}:${port}/`);
});
