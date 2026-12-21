// Cloudflare-Version: der Worker liefert das Spiel aus, ein Durable Object ("Accounts") enthält
// die Datenbank (SQLite im Durable Object) und die Konto-API.
import { DurableObject } from 'cloudflare:workers';
import { configure } from '../server/config.js';
import { useDriver } from '../server/db.js';
import { dispatch, corsHeaders } from '../server/api.js';

// SQLite-Treiber auf Basis von ctx.storage.sql (synchron, wie node:sqlite)
function doDriver(storage) {
  const sql = storage.sql;
  const clean = (a) => a.map((v) => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v));
  return {
    exec(text) {
      // Einzelanweisungen; PRAGMAs/Transaktionsbefehle sind im Durable Object nicht erlaubt
      for (const part of text.split(';')) { const t = part.trim(); if (t && !/^(PRAGMA|BEGIN|COMMIT|ROLLBACK|SAVEPOINT|RELEASE)/i.test(t)) sql.exec(t); }
    },
    prepare(text) {
      return {
        get: (...a) => sql.exec(text, ...clean(a)).toArray()[0],
        all: (...a) => sql.exec(text, ...clean(a)).toArray(),
        run: (...a) => {
          sql.exec(text, ...clean(a)).toArray();
          const r = sql.exec('SELECT changes() AS c, last_insert_rowid() AS id').one();
          return { changes: r.c, lastInsertRowid: r.id };
        },
      };
    },
    transaction: (fn) => storage.transactionSync(fn),
    close() {},
  };
}

const JSON_HEADERS = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };

export class Accounts extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    configure(env);
    useDriver(doDriver(ctx.storage));
  }

  async fetch(request) {
    const url = new URL(request.url);
    const ip = request.headers.get('cf-connecting-ip') || '?';
    const headers = {};
    for (const [k, v] of request.headers) headers[k.toLowerCase()] = v;
    const r = await dispatch({ method: request.method, url, headers, ip, bodyText: () => request.text() });
    return new Response(JSON.stringify(r.data), { status: r.status, headers: JSON_HEADERS });
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      configure(env);
      const cors = corsHeaders(request.headers.get('origin'));
      if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
      let res;
      try {
        const stub = env.ACCOUNTS.get(env.ACCOUNTS.idFromName('main'));
        res = await stub.fetch(request);
      } catch (e) {
        console.error('Durable Object', url.pathname, e && e.stack || e);
        res = new Response(JSON.stringify({ error: 'Server kurz nicht erreichbar. Bitte gleich nochmal versuchen.' }), { status: 503, headers: JSON_HEADERS });
      }
      const out = new Response(res.body, res);
      for (const [k, v] of Object.entries(cors)) out.headers.set(k, v);
      return out;
    }
    return env.ASSETS.fetch(request);
  },
};
