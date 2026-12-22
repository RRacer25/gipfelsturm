// Stellt die öffentlichen Dateien des Spiels für Cloudflare zusammen (ohne Server-Code und Tests).
import { cpSync, rmSync, mkdirSync, writeFileSync } from 'node:fs';

rmSync('.cf-assets', { recursive: true, force: true });
mkdirSync('.cf-assets', { recursive: true });
for (const p of ['index.html', 'css', 'js', 'vendor', 'test']) cpSync(p, `.cf-assets/${p}`, { recursive: true });
writeFileSync('.cf-assets/_headers', '/*\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: same-origin\n');
console.log('Cloudflare-Dateien in .cf-assets bereit');
