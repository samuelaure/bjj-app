import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  DATABASE_URL: z.url(),
  APP_ORIGIN: z.url(),
  // Defaults to secure; only local http dev turns it off.
  COOKIE_SECURE: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),
  // Behind Traefik in production: trust exactly one proxy hop so req.ip is the client's address
  // (used for login throttling) and not Traefik's.
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).default(0),
  // Production sits behind Cloudflare's proxy too, where the hop Traefik sees is Cloudflare's
  // edge, not the client: see common/client-ip.ts. Off by default so dev and tests use req.ip.
  BEHIND_CLOUDFLARE: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  // Directory of the built web app (apps/web/dist). Set in the production image; unset in dev,
  // where Vite serves the app and proxies /api.
  WEB_DIST: z.string().optional(),
});

export type AppConfig = z.infer<typeof envSchema>;

let cached: AppConfig | undefined;

/** Parsed once; a missing or malformed variable stops the process at boot, not at first use. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  if (!cached) {
    const parsed = envSchema.safeParse(env);
    if (!parsed.success) {
      throw new Error(`Invalid environment: ${z.prettifyError(parsed.error)}`);
    }
    cached = parsed.data;
  }
  return cached;
}

export const SESSION_COOKIE = 'bjj_session';
