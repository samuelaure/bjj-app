import 'reflect-metadata';
import { parseArgs } from 'node:util';
import { NestFactory } from '@nestjs/core';
import { emailSchema } from '@bjj/shared';
import { AppModule } from './app.module.js';
import { AuthService } from './auth/auth.service.js';
import { DbService } from './db/db.service.js';

/**
 * Operator commands that must work before any account exists. Usage (inside the api container):
 *
 *   node dist/cli.js create-platform-admin --email you@example.com --name "Your Name"
 *
 * Prints a one-time link to set the password. This is the only way to create a platform admin:
 * there is deliberately no API route that grants is_platform_admin.
 */
const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: { email: { type: 'string' }, name: { type: 'string' } },
});

const command = positionals[0];
if (command !== 'create-platform-admin') {
  console.error('Usage: cli.js create-platform-admin --email <email> --name <display name>');
  process.exit(2);
}

const email = emailSchema.parse(values.email);
const name = values.name?.trim() || email;

const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error'] });
const db = app.get(DbService);
const auth = app.get(AuthService);

const url = await db.run({ userId: null, gymId: null }, async (tx) => {
  const [row] = await tx.$queryRaw<
    { id: string }[]
  >`SELECT app_ensure_account(${email}, ${name}) AS id`;
  const id = row!.id;
  // The account is not visible to bjj_app yet (no self context, no gym), so set self context
  // before touching the row — RLS applies to the CLI exactly as to the API.
  await tx.$queryRaw`SELECT set_config('app.user_id', ${id}, true)`;
  await tx.userAccount.update({ where: { id }, data: { isPlatformAdmin: true } });
  return auth.issuePasswordLink(tx, id, { skipGymCheck: true });
});

console.log(`Platform admin ready: ${email}\nSet the password (valid 72h, single use):\n${url}`);
await app.close();
