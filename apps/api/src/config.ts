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
  // E-mail (Resend). Mail goes out only when BOTH are set and the sending domain is verified in
  // Resend (docs/email.md). Without them the app works exactly the same and sends nothing.
  // Compose passes unset variables as "" — that must mean "not configured", not a boot failure.
  RESEND_API_KEY: z.preprocess((v) => (v === '' ? undefined : v), z.string().min(1).optional()),
  MAIL_FROM: z.preprocess((v) => (v === '' ? undefined : v), z.string().min(3).optional()),
  // Write mails to the test outbox (email_log with body) instead of dropping them. Defaults to on
  // outside production; set "true" on staging so mails can be read there.
  MAIL_LOG: z.enum(['true', 'false']).optional(),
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
