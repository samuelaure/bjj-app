import { Body, Controller, Get, Injectable, Module, Post } from '@nestjs/common';
import { createGymRequestSchema, type CreateGymRequest, type CreateGymResponse } from '@bjj/shared';
import { AuditService } from '../audit/audit.service.js';
import { AuthModule } from '../auth/auth.module.js';
import { AuthService } from '../auth/auth.service.js';
import { PlatformAdminOnly } from '../auth/decorators.js';
import { conflict } from '../common/errors.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { DbService } from '../db/db.service.js';

@Injectable()
export class PlatformService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly auth: AuthService,
  ) {}

  listGyms() {
    return this.db.tx.gym.findMany({
      orderBy: { createdAt: 'asc' },
      select: { id: true, slug: true, name: true, status: true, createdAt: true },
    });
  }

  /** New tenant plus its first admin, in one transaction: either all of it exists or none of it. */
  async createGym(input: CreateGymRequest): Promise<CreateGymResponse> {
    const tx = this.db.tx;
    if (await tx.gym.findUnique({ where: { slug: input.slug } }))
      throw conflict('platform.slug_taken');

    const gym = await tx.gym.create({
      data: {
        name: input.name,
        slug: input.slug,
        timezone: input.timezone,
        locale: input.locale,
        contactEmail: input.contactEmail ?? null,
      },
    });
    // From here on, rows belong to the new gym, so RLS must see it as the current one.
    await this.db.switchGym(gym.id);

    const [row] = await tx.$queryRaw<{ id: string }[]>`
      SELECT app_ensure_account(${input.admin.email}, ${input.admin.displayName}) AS id`;
    const adminId = row!.id;
    await tx.gymRoleAssignment.create({ data: { gymId: gym.id, userId: adminId, role: 'admin' } });
    // The same three methods the 2026-12-01 migration gave existing gyms; the admin edits them.
    await tx.paymentMethod.createMany({
      data: ['Efectivo', 'Bizum', 'Transferencia'].map((name) => ({ gymId: gym.id, name })),
    });

    await this.audit.record({ entity: 'gym', entityId: gym.id, action: 'create', after: gym });
    await this.audit.record({
      entity: 'gym_role',
      entityId: adminId,
      action: 'grant',
      after: { roles: ['admin'] },
    });

    const admin = await tx.userAccount.findUniqueOrThrow({ where: { id: adminId } });
    const adminSetupUrl = admin.passwordHash
      ? null
      : await this.auth.issuePasswordLink(tx, adminId);
    return { gym: { id: gym.id, slug: gym.slug, name: gym.name }, adminSetupUrl };
  }
}

@Controller('platform')
@PlatformAdminOnly()
export class PlatformController {
  constructor(private readonly platform: PlatformService) {}

  @Get('gyms')
  listGyms() {
    return this.platform.listGyms();
  }

  @Post('gyms')
  createGym(@Body(new ZodPipe(createGymRequestSchema)) body: CreateGymRequest) {
    return this.platform.createGym(body);
  }
}

@Module({
  imports: [AuthModule],
  controllers: [PlatformController],
  providers: [PlatformService],
})
export class PlatformModule {}
