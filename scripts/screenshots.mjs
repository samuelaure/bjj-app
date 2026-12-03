// Screenshot every screen, per role, at phone (390 px) and desktop (1280 px) widths, against a
// LOCAL stack (`pnpm dev`). Exists because visual review cannot depend on a browser extension
// being connected (2026-12-02): each deployed block carries these captures, reviewed.
//
//   LOGINS=path/to/logins.json OUT=path/to/dir [BASE=http://localhost:5173] [ONLY=admin,member]
//   node scripts/screenshots.mjs
//
// logins.json: { "<role>": { "email": "...", "password": "..." }, ... } — local test accounts
// only, kept outside the repository. Uses the installed Chrome (channel "chrome"), so no browser
// download is needed.
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';

const BASE = process.env.BASE ?? 'http://localhost:5173';
const OUT = process.env.OUT ?? 'screenshots';
const LOGINS = JSON.parse(readFileSync(process.env.LOGINS, 'utf8'));
const ONLY = process.env.ONLY?.split(',');
/** Only routes whose path or name contains one of these (comma-separated). */
const MATCH = process.env.MATCH?.split(',');
const WIDTHS = [
  { name: 'm', width: 390, height: 844 },
  { name: 'd', width: 1280, height: 860 },
];

/** Routes per role; functions get ids discovered through the API with the role's own session. */
const ROUTES = {
  admin: [
    '/',
    '/members',
    async (api) => `/members/${(await api('/members'))[0].id}`,
    '/payments',
    '/summary',
    { path: '/members/new', name: 'members-new' },
    {
      path: async (api) => `/members/${(await api('/members'))[0].id}`,
      click: 'Editar',
      name: 'member-edit',
    },
    {
      path: async (api) => `/members/${(await api('/members'))[0].id}`,
      click: 'Pausar o congelar',
      name: 'member-pause',
    },
    {
      path: async (api) => `/members/${(await api('/members'))[0].id}`,
      click: 'Cambiar tipo de alumno',
      name: 'member-type',
    },
    { path: '/payments', click: 'Cobrar', name: 'payments-charge' },
    { path: '/settings?tab=plans', click: 'Nuevo plan', name: 'plan-new' },
    { path: '/settings?tab=team', click: 'Añadir persona', name: 'team-add' },
    '/settings',
    '/settings?tab=plans',
    '/settings?tab=methods',
    '/settings?tab=team',
    '/settings?tab=timetable',
    '/settings?tab=terms',
    '/settings?tab=notifications',
    '/finance',
    '/schedule',
    '/inbox',
    async (api) => {
      const day = await api('/classes');
      return day.classes[0] ? `/attendance/${day.classes[0].scheduleId}?date=${day.date}` : '/';
    },
  ],
  reception: ['/', '/members', '/payments'],
  instructor: [
    '/',
    { path: '/', click: 'Ver como alumno', name: 'view-as-create' },
    {
      // Member view of a staff account: create its record (409 if it exists — fine), switch on,
      // capture, and switch back so later routes run as staff again.
      path: '/',
      name: 'view-as-member',
      before: [
        ['/api/auth/member-record', { firstName: 'Profe', lastName: 'Local' }],
        ['/api/auth/view-as-member', { on: true }],
      ],
      after: [['/api/auth/view-as-member', { on: false }]],
    },
    async (api) => {
      const day = await api('/classes');
      return day.classes[0] ? `/attendance/${day.classes[0].scheduleId}?date=${day.date}` : '/';
    },
    '/inbox',
  ],
  member: ['/', '/schedule'],
  guardian: ['/'],
  anonymous: ['/', '/registro/demo'],
};

const browser = await chromium.launch({ channel: 'chrome', headless: true });
mkdirSync(OUT, { recursive: true });
const shots = [];
for (const [role, routes] of Object.entries(ROUTES)) {
  if (ONLY && !ONLY.includes(role)) continue;
  for (const w of WIDTHS) {
    const ctx = await browser.newContext({ viewport: { width: w.width, height: w.height } });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    await page.goto(BASE + '/');
    if (role !== 'anonymous') {
      const cred = LOGINS[role];
      if (!cred) continue;
      // The dev API restarts whenever tsc re-emits (node --watch): retry through a 502.
      let res;
      for (let i = 0; i < 10; i++) {
        res = await page.request.post(`${BASE}/api/auth/login`, {
          data: { email: cred.email, password: cred.password },
          headers: { origin: BASE },
        });
        if (res.status() !== 502) break;
        await page.waitForTimeout(2000);
      }
      if (!res.ok()) throw new Error(`login ${role}: ${res.status()}`);
    }
    const api = async (path) => (await page.request.get(`${BASE}/api${path}`)).json();
    for (const r of routes) {
      // A route is a path, a function of the API returning one, or { path, click, name } to
      // capture an overlay opened by clicking the first button with that accessible name.
      const spec = typeof r === 'object' ? r : { path: r };
      const path = typeof spec.path === 'function' ? await spec.path(api) : spec.path;
      if (MATCH && !MATCH.some((m) => path.includes(m) || spec.name?.includes(m))) continue;
      for (const [url, data] of spec.before ?? []) {
        await page.request.post(BASE + url, { data, headers: { origin: BASE } });
      }
      // 'load' + a short settle, not 'networkidle': Vite's HMR socket and polling screens (the
      // reception QR refetches every 30 s) can keep the network busy and hang the run.
      try {
        await page.goto(BASE + path, { waitUntil: 'load', timeout: 20_000 });
        await page.waitForTimeout(1200);
      } catch (e) {
        console.log(`could not load ${path} as ${role}: ${e}`);
        continue;
      }
      if (spec.click) {
        try {
          await page.getByRole('button', { name: spec.click }).first().click({ timeout: 5000 });
          await page.waitForTimeout(600);
        } catch (e) {
          console.log(`could not click "${spec.click}" on ${path} as ${role}: ${e}`);
          continue;
        }
      }
      const slug = spec.name ?? (path.replace(/[/?=&]+/g, '_').replace(/^_|_$/g, '') || 'home');
      const file = join(OUT, `${role}-${w.name}-${slug}.png`.slice(0, 120));
      // Overlays are captured as the viewport (what the user sees); pages full length.
      await page.screenshot({ path: file, fullPage: !spec.click && !spec.name?.endsWith('-new') });
      shots.push(file);
      for (const [url, data] of spec.after ?? []) {
        await page.request.post(BASE + url, { data, headers: { origin: BASE } });
      }
    }
    if (errors.length)
      console.log(`console errors (${role}, ${w.name}):\n  ${errors.join('\n  ')}`);
    await ctx.close();
  }
}
await browser.close();
console.log(`${shots.length} screenshots in ${OUT}`);
