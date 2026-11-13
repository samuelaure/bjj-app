import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import pg from 'pg';
import request from 'supertest';
import type { GymRole } from '@bjj/shared';
import { createApp } from '../src/app.factory.js';
import { hashPassword } from '../src/auth/crypto.js';

export const PASSWORD = 'correct-horse-battery';

/** Superuser connection for seeding and inspection — it bypasses RLS, so never assert isolation through it. */
export function ownerPool(): pg.Pool {
  return new pg.Pool({ connectionString: process.env['MIGRATION_DATABASE_URL'] });
}

/** The RLS-restricted role, exactly as the API connects. */
export function appPool(): pg.Pool {
  return new pg.Pool({ connectionString: process.env['DATABASE_URL'] });
}

export async function resetData(owner: pg.Pool): Promise<void> {
  await owner.query(
    'TRUNCATE audit_log, auth_session, login_attempt, password_token, gym_role, user_account, gym CASCADE',
  );
}

let passwordHash: string | undefined;

export async function seedGym(owner: pg.Pool, slug: string): Promise<string> {
  const { rows } = await owner.query<{ id: string }>(
    `INSERT INTO gym (slug, name, updated_at) VALUES ($1, $2, now()) RETURNING id`,
    [slug, `Gym ${slug}`],
  );
  return rows[0]!.id;
}

export async function seedUser(
  owner: pg.Pool,
  email: string,
  opts: {
    gyms?: Array<{ gymId: string; roles: GymRole[] }>;
    platformAdmin?: boolean;
    password?: boolean;
  } = {},
): Promise<string> {
  passwordHash ??= await hashPassword(PASSWORD);
  const { rows } = await owner.query<{ id: string }>(
    `INSERT INTO user_account (email, display_name, password_hash, is_platform_admin, updated_at)
     VALUES ($1, $2, $3, $4, now()) RETURNING id`,
    [
      email,
      email.split('@')[0],
      opts.password === false ? null : passwordHash,
      opts.platformAdmin ?? false,
    ],
  );
  const id = rows[0]!.id;
  for (const g of opts.gyms ?? []) {
    for (const role of g.roles) {
      await owner.query('INSERT INTO gym_role (gym_id, user_id, role) VALUES ($1, $2, $3)', [
        g.gymId,
        id,
        role,
      ]);
    }
  }
  return id;
}

export async function startApp(): Promise<INestApplication> {
  const app = await createApp();
  await app.init();
  return app;
}

/** Logs in and returns a supertest agent that carries the session cookie. */
export async function loginAs(app: INestApplication, email: string, gymId?: string) {
  const agent = request.agent(app.getHttpServer());
  const res = await agent.post('/api/auth/login').send({ email, password: PASSWORD, gymId });
  if (res.status !== 200 || res.body.status !== 'ok') {
    throw new Error(`login failed for ${email}: ${res.status} ${JSON.stringify(res.body)}`);
  }
  return agent;
}
