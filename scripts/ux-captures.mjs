// Before/after captures of the main staff screens for UX review, at phone (390 px) and desktop
// (1440 px) widths, optionally in dark mode. Against a LOCAL stack (`pnpm dev`) with `seed-demo`.
//
//   LOGINS=path/to/logins.json OUT=docs/ux/capturas/despues [BASE=http://localhost:5173]
//   [SCHEME=light|dark] [PREFIX=antes] node scripts/ux-captures.mjs
//
// logins.json: { "admin": { "email": "...", "password": "..." }, ... } — local accounts only,
// kept outside the repository (same file scripts/screenshots.mjs uses).
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';

const BASE = process.env.BASE ?? 'http://localhost:5173';
const OUT = process.env.OUT ?? 'docs/ux/capturas';
const SCHEME = process.env.SCHEME ?? 'light';
const PREFIX = process.env.PREFIX ? `${process.env.PREFIX}-` : '';
const LOGINS = JSON.parse(readFileSync(process.env.LOGINS, 'utf8'));
const WIDTHS = [
  { name: '390', width: 390, height: 844 },
  { name: '1440', width: 1440, height: 900 },
];

const firstMember = async (api) => `/members/${(await api('/members'))[0].id}`;
const firstClass = async (api) => {
  const day = await api('/classes');
  return day.classes[0] ? `/attendance/${day.classes[0].scheduleId}?date=${day.date}` : '/';
};

const SCREENS = [
  { name: 'inicio-clases', path: '/' },
  { name: 'panel', path: '/summary' },
  { name: 'alumnos', path: '/members' },
  { name: 'ficha-alumno', path: firstMember },
  { name: 'asistencia-clase', path: firstClass },
  { name: 'pagos', path: '/payments' },
];

// CHROME: a browser binary to use instead of Playwright's download (e.g. a preinstalled one).
const browser = await chromium.launch(
  process.env.CHROME ? { executablePath: process.env.CHROME } : {},
);
mkdirSync(OUT, { recursive: true });
let count = 0;
for (const w of WIDTHS) {
  const ctx = await browser.newContext({
    viewport: { width: w.width, height: w.height },
    colorScheme: SCHEME,
  });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log(`pageerror: ${e}`));
  await page.goto(BASE + '/');
  const cred = LOGINS.admin;
  const res = await page.request.post(`${BASE}/api/auth/login`, {
    data: cred,
    headers: { origin: BASE },
  });
  if (!res.ok()) throw new Error(`login: ${res.status()}`);
  const api = async (p) => (await page.request.get(`${BASE}/api${p}`)).json();
  for (const s of SCREENS) {
    const path = typeof s.path === 'function' ? await s.path(api) : s.path;
    await page.goto(BASE + path, { waitUntil: 'load' });
    await page.waitForTimeout(1500);
    const suffix = SCHEME === 'dark' ? '-oscuro' : '';
    await page.screenshot({
      path: join(OUT, `${PREFIX}${s.name}-${w.name}${suffix}.png`),
      fullPage: true,
    });
    count++;
  }
  await ctx.close();
}
await browser.close();
console.log(`${count} capturas en ${OUT}`);
