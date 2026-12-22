// Lokaler Server (Node 22.13+): liefert das Spiel aus und stellt die Konto-API unter /api bereit.
// Start: npm run server  →  http://localhost:8080
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import { openDb } from './db-node.js';
import { dispatch, corsHeaders } from './api.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
// Nur diese Teile des Repos sind öffentlich
const PUBLIC = ['index.html', 'css', 'js', 'vendor', 'test'];
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.ico': 'image/x-icon' };

function clientIp(req) {
  if (config.trustProxy && req.headers['x-forwarded-for']) return String(req.headers['x-forwarded-for']).split(',')[0].trim();
  return req.socket.remoteAddress || '?';
}
async function bodyText(req) {
  let size = 0;
  const chunks = [];
  for await (const c of req) { size += c.length; if (size > 400_000) break; chunks.push(c); }
  return Buffer.concat(chunks).toString('utf8');
}
function send(res, status, data, extra = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extra });
  res.end(JSON.stringify(data));
}

async function serveStatic(res, url) {
  let p = decodeURIComponent(url.pathname);
  if (p === '/') p = '/index.html';
  if (p === '/test' || p === '/test/') p = '/test/index.html';
  const rel = p.replace(/^\/+/, '');
  if (!PUBLIC.some((x) => rel === x || rel.startsWith(`${x}/`))) return send(res, 404, { error: 'Nicht gefunden.' });
  const file = normalize(join(ROOT, rel));
  if (!file.startsWith(ROOT.endsWith(sep) ? ROOT : ROOT + sep)) return send(res, 404, { error: 'Nicht gefunden.' });
  try { const st = await stat(file); if (!st.isFile()) throw new Error(); } catch { return send(res, 404, { error: 'Nicht gefunden.' }); }
  res.writeHead(200, {
    'Content-Type': MIME[extname(file)] || 'application/octet-stream',
    'Cache-Control': extname(file) === '.html' ? 'no-cache' : 'public, max-age=300',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(await readFile(file));
}

export async function handle(req, res) {
  const url = new URL(req.url, 'http://local');
  const cors = corsHeaders(req.headers.origin);
  try {
    if (!url.pathname.startsWith('/api/')) {
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 404, { error: 'Nicht gefunden.' });
      return await serveStatic(res, url);
    }
    if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
    const r = await dispatch({ method: req.method, url, headers: req.headers, ip: clientIp(req), bodyText: () => bodyText(req) });
    send(res, r.status, r.data, cors);
  } catch (e) {
    console.error(e);
    send(res, 500, { error: 'Interner Serverfehler.' }, cors);
  }
}

export function start({ port = config.port, dbPath = config.dbPath } = {}) {
  openDb(dbPath);
  const server = createServer(handle);
  return new Promise((resolve) => server.listen(port, () => resolve(server)));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === normalize(process.argv[1])) {
  start().then(() => console.log(`Gipfelsturm läuft auf http://localhost:${config.port}`));
}
