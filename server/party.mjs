// The whole game on one computer: the website, the database and the live updates.
//
//   npm run party   the finished site, for playing over your own Wi-Fi
//   npm run dev     the same with hot reload, for working on the site
//
// It answers the same two addresses Supabase does, so the site can't tell the difference:
//   POST /rest/v1/rpc/<function>     call a game function
//   WS   /realtime/v1/websocket      hear about changes as they happen
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { onBroadcast, openDatabase, rpc } from './database.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.woff': 'font/woff',
};

export async function startParty({ port = 3000, dev = false } = {}) {
  const db = await openDatabase();
  const server = http.createServer();
  const site = dev ? await hotReload(server) : serveBuiltSite;

  server.on('request', (req, res) => {
    const { pathname } = new URL(req.url, 'http://party');
    const fn = pathname.match(/^\/rest\/v1\/rpc\/(trivia_[a-z]+)$/)?.[1];
    if (fn && req.method === 'POST') return callFunction(db, fn, req, res);
    if (pathname === '/party.json') return json(res, 200, { address: `http://${wifiAddress()}:${server.address().port}` });
    site(req, res);
  });

  const sockets = new WebSocketServer({ noServer: true });
  server.on('upgrade', (req, socket, head) => {
    if (req.url.startsWith('/realtime/v1/websocket')) {
      sockets.handleUpgrade(req, socket, head, (ws) => listen(ws));
    }
  });
  await onBroadcast(db, (topic, event, payload) => {
    const message = JSON.stringify([null, null, `realtime:${topic}`, 'broadcast', { type: 'broadcast', event, payload }]);
    for (const ws of sockets.clients) if (ws.topics.has(`realtime:${topic}`)) ws.send(message);
  });

  await new Promise((ready) => server.listen(port, '0.0.0.0', ready));
  return {
    db,
    port: server.address().port,
    close: () => { for (const ws of sockets.clients) ws.terminate(); server.close(); },
  };
}

// Just enough of the Phoenix protocol for supabase-js: join, leave and heartbeat.
function listen(ws) {
  ws.topics = new Set();
  ws.on('error', () => ws.terminate());
  ws.on('message', (data, isBinary) => {
    if (isBinary) return;
    const [joinRef, ref, topic, event] = JSON.parse(data);
    if (event === 'phx_join') ws.topics.add(topic);
    else if (event === 'phx_leave') ws.topics.delete(topic);
    else if (event !== 'heartbeat') return;
    const response = event === 'phx_join' ? { postgres_changes: [] } : {};
    ws.send(JSON.stringify([joinRef, ref, topic, 'phx_reply', { status: 'ok', response }]));
  });
}

async function callFunction(db, fn, req, res) {
  try {
    let body = '';
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 10_000) throw new Error('bad_request');
    }
    json(res, 200, await rpc(db, fn, JSON.parse(body || '{}')));
  } catch (error) {
    json(res, 400, { code: error.code ?? 'P0001', message: error.message, details: null, hint: null });
  }
}

function json(res, status, value) {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(JSON.stringify(value ?? null));
}

function serveBuiltSite(req, res) {
  const dist = path.join(root, 'dist');
  const wanted = path.join(dist, decodeURIComponent(new URL(req.url, 'http://party').pathname));
  const isFile = wanted.startsWith(dist) && fs.existsSync(wanted) && fs.statSync(wanted).isFile();
  const file = isFile ? wanted : path.join(dist, 'index.html');  // /PSZN opens the site too
  res.writeHead(200, {
    'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream',
    'cache-control': file.includes(`${path.sep}assets${path.sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache',
  });
  fs.createReadStream(file).pipe(res);
}

async function hotReload(server) {
  const { createServer } = await import('vite');
  const vite = await createServer({
    root,
    server: { middlewareMode: true, hmr: { server }, allowedHosts: true },
  });
  return vite.middlewares;
}

function wifiAddress() {
  const found = Object.values(os.networkInterfaces()).flat()
    .filter((i) => i.family === 'IPv4' && !i.internal).map((i) => i.address);
  return found.find((a) => a.startsWith('192.168.')) ?? found.find((a) => a.startsWith('10.')) ?? found[0] ?? 'localhost';
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { port } = await startParty({
    port: Number(process.env.PORT ?? 3000),
    dev: process.argv.includes('--dev'),
  });
  console.log(`\n  Trivia Night is on.\n\n  On this computer:  http://localhost:${port}\n  On your Wi-Fi:     http://${wifiAddress()}:${port}\n`);
}
