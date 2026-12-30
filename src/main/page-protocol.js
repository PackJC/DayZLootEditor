// Serves the interface from app://editor/ instead of file://, so the window can't read
// anything on disk except the interface's own files.

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { protocol } from 'electron';

export const ORIGIN = 'app://editor';
export const START_PAGE = `${ORIGIN}/renderer/index.html`;

const SOURCE = fileURLToPath(new URL('..', import.meta.url));
const FOLDERS = ['renderer', 'core', 'languages'];
const TYPES = {
  '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript',
  '.svg': 'image/svg+xml', '.png': 'image/png',
};

// Only the app's own scripts and styles run, nothing is fetched from the internet, and
// "trusted-types 'none'" makes the browser itself refuse any attempt to insert HTML.
const CONTENT_SECURITY_POLICY = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
  "require-trusted-types-for 'script'",
  "trusted-types 'none'",
].join('; ');

/** Must run before the app is ready. */
export function registerScheme() {
  protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true } }]);
}

export function servePages() {
  protocol.handle('app', async (request) => {
    const { host, pathname } = new URL(request.url);
    const file = path.join(SOURCE, decodeURIComponent(pathname));
    const allowed = FOLDERS.some((folder) => file.startsWith(path.join(SOURCE, folder) + path.sep));
    const type = TYPES[path.extname(file)];
    if (host !== 'editor' || !allowed || !type) return new Response('Not found', { status: 404 });
    try {
      return new Response(await readFile(file), {
        headers: {
          'Content-Type': `${type}; charset=utf-8`,
          'Content-Security-Policy': CONTENT_SECURITY_POLICY,
          'X-Content-Type-Options': 'nosniff',
        },
      });
    } catch {
      return new Response('Not found', { status: 404 });
    }
  });
}
