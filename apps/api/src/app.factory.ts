import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import cookieParser from 'cookie-parser';
import type { NextFunction, Request, Response } from 'express';
import { AppModule } from './app.module.js';
import { cloudflareClientIp } from './common/client-ip.js';
import { loadConfig } from './config.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Shared by main.ts and the integration tests, so tests exercise the real middleware stack. */
export async function createApp(): Promise<INestApplication> {
  const config = loadConfig();
  const app: NestExpressApplication = await NestFactory.create<NestExpressApplication>(AppModule, {
    logger: config.NODE_ENV === 'test' ? ['error'] : undefined,
  });
  app.setGlobalPrefix('api');
  app.set('trust proxy', config.TRUST_PROXY_HOPS);
  // First middleware, so the throttler and login attempts all see the same client address.
  if (config.BEHIND_CLOUDFLARE) app.use(cloudflareClientIp);
  app.disable('x-powered-by');
  app.use(cookieParser());

  // CSRF: the session is a cookie, so a cross-site form could otherwise ride on it. Browsers send
  // Origin on every cross-site non-GET request; reject any that is not our own. Requests without
  // Origin (curl, the CLI, server-to-server) carry no ambient browser cookie, so they are not a
  // CSRF vector. The Origin check is the control for every body type, including the one multipart
  // route (receipt upload, /portal/reports), which a plain cross-site HTML form could produce.
  const allowedOrigin = new URL(config.APP_ORIGIN).origin;
  app.use((req: Request, res: Response, next: NextFunction) => {
    const origin = req.get('origin');
    if (!SAFE_METHODS.has(req.method) && origin && origin !== allowedOrigin) {
      res.status(403).json({ error: { code: 'auth.bad_origin' } });
      return;
    }
    next();
  });

  app.use(securityHeaders(config.COOKIE_SECURE));
  if (config.WEB_DIST) serveWebApp(app, config.WEB_DIST);

  app.enableShutdownHooks();
  return app;
}

// No helmet dependency: these few headers are the whole need, and seeing them here is clearer.
// CSP has no 'unsafe-inline' for scripts: the PWA registration script is an external file
// (registerSW.js), and nothing else is inline. Tested against the built app in a browser.
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  // Tailwind is a stylesheet; React sets no inline styles today. 'unsafe-inline' for styles only,
  // because some libraries (e.g. a QR scanner in Release 1) inject style attributes.
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "connect-src 'self'",
  "worker-src 'self'",
  "manifest-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

function securityHeaders(https: boolean) {
  return (_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Content-Security-Policy', CSP);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('X-Frame-Options', 'DENY');
    // camera=(self): the QR check-in in Release 1 needs it; everything else is off.
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=()');
    if (https) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    next();
  };
}

/**
 * Production serves the built PWA from the API container: one origin (no CORS, the session
 * cookie and Origin check just work) and one container fewer on a small VPS.
 */
function serveWebApp(app: NestExpressApplication, dir: string) {
  const index = join(dir, 'index.html');
  if (!existsSync(index)) throw new Error(`WEB_DIST has no index.html: ${dir}`);
  app.useStaticAssets(dir, {
    index: false,
    setHeaders: (res, path) => {
      // Hashed filenames never change content: cache forever. Everything else (index.html,
      // sw.js, manifest) must revalidate, or phones keep running an old version indefinitely.
      res.setHeader(
        'Cache-Control',
        path.includes(`${join(dir, 'assets')}`)
          ? 'public, max-age=31536000, immutable'
          : 'no-cache',
      );
    },
  });
  // SPA fallback: any non-API GET that is not a file gets index.html, so deep links like
  // /set-password?token=... work on a fresh load.
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (
      (req.method !== 'GET' && req.method !== 'HEAD') ||
      req.path.startsWith('/api/') ||
      req.path === '/api'
    )
      return next();
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(index);
  });
}
