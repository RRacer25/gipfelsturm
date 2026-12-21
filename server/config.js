// Konfiguration ausschließlich über Umgebungsvariablen – keine Geheimnisse im Code.
const ENV = globalThis.process?.env || {};

export const config = build(ENV);
function build(env) {
  return {
    port: Number(env.PORT || 8080),
    dbPath: env.DB_PATH || './data/gipfelsturm.db',
    sessionDays: Number(env.SESSION_DAYS || 60),
    trustProxy: env.TRUST_PROXY === '1',
    regPerIp: Number(env.REG_LIMIT_PER_IP || 20),
    // Name des Owner-Kontos. Der Name ist reserviert und kann nicht neu registriert oder gelöscht werden.
    ownerNick: env.OWNER_NICK || 'RRacer25',
    // Seiten, die die API von außen aufrufen dürfen (z. B. die GitHub-Pages-Version des Spiels)
    allowedOrigins: String(env.ALLOWED_ORIGINS || 'https://rracer25.github.io,http://localhost:8124,http://localhost:8080,http://127.0.0.1:8124')
      .split(',').map((s) => s.trim()).filter(Boolean),
  };
}
// Cloudflare: Umgebung kommt aus den Worker-Bindings
export function configure(env) { Object.assign(config, build({ ...ENV, ...env })); }
