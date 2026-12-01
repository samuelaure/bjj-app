import 'reflect-metadata';
import { parseArgs } from 'node:util';
import { NestFactory } from '@nestjs/core';
import { createGymRequestSchema, emailSchema } from '@bjj/shared';
import { AppModule } from './app.module.js';
import { AuthService } from './auth/auth.service.js';
import { DbService } from './db/db.service.js';
import { PlatformService } from './platform/platform.controller.js';
import { seedDemo } from './seed/demo.js';

/**
 * Operator commands that must work before any account exists. Usage (inside the api container):
 *
 *   node dist/cli.js create-platform-admin --email you@example.com --name "Your Name"
 *   node dist/cli.js seed-demo --email admin@example.com --name "Admin Name"
 *
 * create-platform-admin prints a one-time link to set the password. It is the only way to create
 * a platform admin: there is deliberately no API route that grants is_platform_admin.
 *
 * seed-demo creates the gym "demo" with its admin (same path as the platform UI) and fills it
 * with fictitious members, the real timetable, three weeks of attendance and payments. It refuses
 * to run if the gym already exists, so it can never mix demo rows into a gym with real data.
 */
const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: { email: { type: 'string' }, name: { type: 'string' } },
});

const command = positionals[0];
if (command !== 'create-platform-admin' && command !== 'seed-demo') {
  console.error('Usage: cli.js <create-platform-admin|seed-demo> --email <email> --name <name>');
  process.exit(2);
}

const email = emailSchema.parse(values.email);
const name = values.name?.trim() || email;

const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error'] });
const db = app.get(DbService);
const auth = app.get(AuthService);

if (command === 'seed-demo') {
  const platform = app.get(PlatformService);
  if (
    await db.run({ userId: null, gymId: null }, (tx) =>
      tx.gym.findUnique({ where: { slug: 'demo' } }),
    )
  ) {
    console.error('Gym "demo" already exists: refusing to seed it again.');
    await app.close();
    process.exit(1);
  }
  const result = await db.run({ userId: null, gymId: null }, async (tx) => {
    const created = await platform.createGym(
      createGymRequestSchema.parse({
        name: 'Academia Demo BJJ',
        slug: 'demo',
        admin: { email, displayName: name },
      }),
    );
    const admin = await tx.userAccount.findUniqueOrThrow({ where: { email } });
    const counts = await seedDemo(tx, created.gym.id, admin.id, 'Europe/Madrid');
    return { ...counts, url: created.adminSetupUrl };
  });
  console.log(`Demo gym ready: ${JSON.stringify({ ...result, url: undefined })}`);
  console.log(
    result.url
      ? `Admin ${email}: set the password (valid 72h, single use):
${result.url}`
      : `Admin ${email} already had a password: log in with it.`,
  );
  await app.close();
  process.exit(0);
}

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
