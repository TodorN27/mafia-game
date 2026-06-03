const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");

const PORT = Number(process.env.PORT || 8787);
const ROOT = __dirname;
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, ".mafia-data");
const ROOM_STORE = path.join(DATA_DIR, "rooms.json");
const rooms = new Map();
const MAX_BODY = 2 * 1024 * 1024;
const ROOM_TTL_MS = 12 * 60 * 60 * 1000;
let saveTimer = null;

function ensureDataDir() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

function loadRooms() {
  try {
    ensureDataDir();
    const parsed = JSON.parse(fs.readFileSync(ROOM_STORE, "utf8"));
    Object.entries(parsed.rooms || {}).forEach(([code, room]) => rooms.set(code, room));
  } catch (_) {
    // First run or malformed cache: start clean.
  }
}

function scheduleSaveRooms() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      ensureDataDir();
      const payload = { savedAt: Date.now(), rooms: Object.fromEntries(rooms) };
      fs.writeFileSync(ROOM_STORE, JSON.stringify(payload, null, 2));
    } catch (err) {
      console.warn("Could not persist room backups:", err.message);
    }
  }, 150);
}

function send(res, status, body, type = "application/json") {
  const payload = type === "application/json" ? JSON.stringify(body) : body;
  res.writeHead(status, {
    "content-type": type,
    "cache-control": "no-store",
    "access-control-allow-origin": "*",
    "access-control-allow-methods": "GET,POST,OPTIONS",
    "access-control-allow-headers": "content-type"
  });
  res.end(payload);
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
      if (body.length > MAX_BODY) {
        reject(new Error("Request too large"));
        req.destroy();
      }
    });
    req.on("end", () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on("error", reject);
  });
}

function roomCodeFrom(url) {
  const match = url.pathname.match(/^\/api\/rooms\/([A-Z0-9]{6})(?:\/(.+))?$/);
  if (!match) return null;
  return { code: match[1], action: match[2] || "" };
}

function cleanupRooms() {
  const now = Date.now();
  let changed = false;
  for (const [code, room] of rooms) {
    if (now - room.updatedAt > ROOM_TTL_MS) {
      rooms.delete(code);
      changed = true;
    }
  }
  if (changed) scheduleSaveRooms();
}

function manifest() {
  return {
    name: "Mafia - Synchronized Game Engine",
    short_name: "Mafia",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#080808",
    theme_color: "#080808",
    icons: [{
      src: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 512 512'%3E%3Crect width='512' height='512' fill='%23080808'/%3E%3Ctext x='256' y='330' text-anchor='middle' font-size='280' font-family='Georgia' fill='%23C41E3A'%3EM%3C/text%3E%3C/svg%3E",
      sizes: "512x512",
      type: "image/svg+xml",
      purpose: "any maskable"
    }]
  };
}

function serviceWorker() {
  return `const CACHE='mafia-v2';
self.addEventListener('install',event=>{event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(['/','/mafia.html','/manifest.json'])));self.skipWaiting();});
self.addEventListener('activate',event=>{event.waitUntil(clients.claim());});
self.addEventListener('fetch',event=>{
  if (event.request.url.includes('/api/')) return;
  event.respondWith(fetch(event.request).then(response=>{
    const copy=response.clone();
    caches.open(CACHE).then(cache=>cache.put(event.request,copy));
    return response;
  }).catch(()=>caches.match(event.request)));
});`;
}

function serveStatic(req, res, url) {
  const requested = url.pathname === "/" ? "mafia.html" : decodeURIComponent(url.pathname.slice(1));
  if (requested.startsWith(".") || requested.includes("/.")) return send(res, 404, "Not found", "text/plain");
  const filePath = path.resolve(ROOT, requested);
  if (!filePath.startsWith(ROOT)) return send(res, 403, "Forbidden", "text/plain");
  fs.readFile(filePath, (err, data) => {
    if (err) return send(res, 404, "Not found", "text/plain");
    const ext = path.extname(filePath).toLowerCase();
    const type = ext === ".html" ? "text/html; charset=utf-8" : ext === ".js" ? "text/javascript; charset=utf-8" : "application/octet-stream";
    send(res, 200, data, type);
  });
}

const server = http.createServer(async (req, res) => {
  if (req.method === "OPTIONS") return send(res, 204, {});
  cleanupRooms();

  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  if (url.pathname === "/api/health") {
    return send(res, 200, { ok: true, rooms: rooms.size, persistent: true });
  }
  if (url.pathname === "/manifest.json") {
    return send(res, 200, manifest());
  }
  if (url.pathname === "/sw.js") {
    return send(res, 200, serviceWorker(), "text/javascript; charset=utf-8");
  }

  const room = roomCodeFrom(url);
  if (room) {
    if (req.method === "GET" && room.action === "backup") {
      const stored = rooms.get(room.code);
      return send(res, stored ? 200 : 404, stored ? { backup: stored.backup, updatedAt: stored.updatedAt } : { error: "No backup for this room." });
    }

    if (req.method === "POST" && room.action === "backup") {
      try {
        const payload = await readJson(req);
        if (!payload.backup || payload.backup.roomCode !== room.code) return send(res, 400, { error: "Invalid backup." });
        rooms.set(room.code, { backup: payload.backup, updatedAt: Date.now() });
        scheduleSaveRooms();
        return send(res, 200, { ok: true });
      } catch (err) {
        return send(res, 400, { error: "Invalid JSON." });
      }
    }

    return send(res, 404, { error: "Unknown room endpoint." });
  }

  serveStatic(req, res, url);
});

loadRooms();
server.listen(PORT, "0.0.0.0", () => {
  console.log(`Mafia backend running at http://localhost:${PORT}`);
  console.log("Open this URL on your phone using your computer's LAN IP.");
});
