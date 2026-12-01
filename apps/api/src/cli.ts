import 'reflect-metadata';
import { randomInt } from 'node:crypto';
import { parseArgs } from 'node:util';
import { NestFactory } from '@nestjs/core';
import { createGymRequestSchema, emailSchema } from '@bjj/shared';
import { AppModule } from './app.module.js';
import { AuthService } from './auth/auth.service.js';
import { hashPassword } from './auth/crypto.js';
import { DbService } from './db/db.service.js';
import { PlatformService } from './platform/platform.controller.js';
import { seedDemo } from './seed/demo.js';

/**
 * Operator commands that must work before any account exists. Usage (inside the api container):
 *
 *   node dist/cli.js create-platform-admin --email you@example.com --name "Your Name"
 *   node dist/cli.js seed-demo --email admin@example.com --name "Admin Name" [--test-users]
 *
 * create-platform-admin prints a one-time link to set the password. It is the only way to create
 * a platform admin: there is deliberately no API route that grants is_platform_admin.
 *
 * seed-demo creates the gym "demo" with its admin (same path as the platform UI) and fills it
 * with fictitious members, the real timetable, a month of attendance and payments. If the gym
 * already exists it seeds into it only when it holds no people at all (an emptied demo, so the
 * admin's account and password survive a refresh) — it never mixes demo rows into a gym with
 * data. --test-users adds one login per role (see TEST_USERS) with a generated password, printed
 * once: they exist so a demo can be walked through as each role.
 */
const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    email: { type: 'string' },
    name: { type: 'string' },
    'test-users': { type: 'boolean' },
  },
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

/** One login per gym role for walking through a demo. Reserved .test domain: never deliverable. */
const TEST_USERS = [
  { email: 'dueno@demo.test', name: 'Dueño Demo', roles: ['admin'] },
  { email: 'recepcion@demo.test', name: 'Recepción Demo', roles: ['reception'] },
  { email: 'profe.ana@demo.test', name: 'Ana (profesora)', roles: ['instructor'] },
  { email: 'profe.carlos@demo.test', name: 'Carlos (profesor)', roles: ['instructor'] },
  { email: 'alumno@demo.test', name: 'Alumno Demo', roles: ['member'] },
] as const;

/** 3×4 lower-case letters and digits (no 0/o/1/l): ~62 bits, and easy to type on a phone. */
function demoPassword(): string {
  const alphabet = 'abcdefghijkmnpqrstuvwxyz23456789';
  const group = () =>
    Array.from({ length: 4 }, () => alphabet[randomInt(alphabet.length)]).join('');
  return `${group()}-${group()}-${group()}`;
}

if (command === 'seed-demo') {
  const platform = app.get(PlatformService);
  const existing = await db.run({ userId: null, gymId: null }, (tx) =>
    tx.gym.findUnique({ where: { slug: 'demo' } }),
  );
  if (existing) {
    const people = await db.run({ userId: null, gymId: existing.id }, (tx) =>
      tx.person.count({ where: { gymId: existing.id } }),
    );
    if (people > 0) {
      console.error('Gym "demo" already has people in it: refusing to seed it again.');
      await app.close();
      process.exit(1);
    }
  }

  let setupUrl: string | null = null;
  const gymId =
    existing?.id ??
    (await (async () => {
      const created = await db.run({ userId: null, gymId: null }, () =>
        platform.createGym(
          createGymRequestSchema.parse({
            name: 'Academia Demo BJJ',
            slug: 'demo',
            admin: { email, displayName: name },
          }),
        ),
      );
      setupUrl = created.adminSetupUrl;
      return created.gym.id;
    })());

  const created: Array<{ email: string; roles: readonly string[]; password: string | null }> = [];
  const result = await db.run({ userId: null, gymId }, async (tx) => {
    const admin = await tx.userAccount.findFirst({
      where: { email, roles: { some: { gymId, role: 'admin' } } },
    });
    if (!admin) throw new Error(`${email} is not an admin of gym "demo".`);

    const instructors: string[] = [];
    if (values['test-users']) {
      for (const u of TEST_USERS) {
        const [row] = await tx.$queryRaw<
          { id: string }[]
        >`SELECT app_ensure_account(${u.email}, ${u.name}) AS id`;
        const userId = row!.id;
        await tx.gymRoleAssignment.createMany({
          data: u.roles.map((role) => ({ gymId, userId, role, isDemo: true })),
          skipDuplicates: true,
        });
        await tx.auditLog.create({
          data: {
            gymId,
            entity: 'gym_role',
            entityId: userId,
            action: 'grant',
            after: { roles: [...u.roles] },
          },
        });
        const account = await tx.userAccount.findUniqueOrThrow({ where: { id: userId } });
        let password: string | null = null;
        // An account that already has a password keeps it: re-running never locks anyone out.
        if (!account.passwordHash) {
          password = demoPassword();
          // user_account is writable only in its own context (RLS), as on the set-password path.
          await tx.$queryRaw`SELECT set_config('app.user_id', ${userId}, true)`;
          await tx.userAccount.update({
            where: { id: userId },
            data: { passwordHash: await hashPassword(password) },
          });
        }
        created.push({ email: u.email, roles: u.roles, password });
        if (u.roles.includes('instructor' as never)) instructors.push(userId);
      }
    }
    return seedDemo(tx, gymId, [admin.id, ...instructors], 'Europe/Madrid');
  });

  console.log(`Demo gym ready: ${JSON.stringify(result)}`);
  console.log(
    setupUrl
      ? `Admin ${email}: set the password (valid 72h, single use):
${setupUrl}`
      : `Admin ${email} already had a password: log in with it.`,
  );
  for (const u of created) {
    console.log(`${u.roles.join('+')}	${u.email}	${u.password ?? '(already had a password)'}`);
  }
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
