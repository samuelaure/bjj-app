import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';
import { loadConfig } from '../config.js';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);

  constructor() {
    super({ adapter: new PrismaPg(loadConfig().DATABASE_URL) });
  }

  async onModuleInit(): Promise<void> {
    await this.$connect();
    await this.assertRlsApplies();
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }

  /**
   * Refuse to boot if the API's role would bypass row-level security. Pointing DATABASE_URL at
   * the owner/superuser is an easy misconfiguration (it "just works", every test of the happy path
   * passes) and it silently disables tenant isolation for everything. Failing at boot makes it
   * impossible to miss.
   */
  private async assertRlsApplies(): Promise<void> {
    const rows = await this.$queryRaw<
      { rolname: string; rolsuper: boolean; rolbypassrls: boolean }[]
    >`
      SELECT rolname, rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user`;
    const role = rows[0];
    if (!role || role.rolsuper || role.rolbypassrls) {
      throw new Error(
        `DATABASE_URL connects as "${role?.rolname ?? 'unknown'}", which bypasses row-level security. ` +
          'The API must use the restricted application role (bjj_app).',
      );
    }
    this.logger.log(`Connected as ${role.rolname} (RLS enforced)`);
  }
}
