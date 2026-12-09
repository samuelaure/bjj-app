import { Global, Module } from '@nestjs/common';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AuditService } from './audit/audit.service.js';
import { AuthGuard } from './auth/auth.guard.js';
import { AuthModule } from './auth/auth.module.js';
import { loadConfig } from './config.js';
import { DbContextInterceptor } from './db/db-context.interceptor.js';
import { DbModule } from './db/db.module.js';
import { HealthController } from './health.controller.js';
import { PlatformModule } from './platform/platform.controller.js';
import { StaffModule } from './staff/staff.controller.js';
import { ImportModule } from './import/import.controller.js';
import { MembersModule } from './members/members.controller.js';
import { ClassesModule } from './classes/classes.controller.js';
import { PaymentsModule } from './payments/payments.controller.js';
import { DashboardModule } from './dashboard/dashboard.controller.js';
import { PortalModule } from './portal/portal.controller.js';
import { ScheduleModule } from './schedule/schedule.controller.js';
import { TermsModule } from './terms/terms.controller.js';
import { FeedbackModule } from './feedback/feedback.controller.js';
import { PlanChangesModule } from './plan-changes/plan-changes.controller.js';
import { FinanceModule } from './finance/finance.controller.js';
import { MailModule } from './mail/notifications.controller.js';
import { SignupModule } from './signup/signup.controller.js';
import { SettingsModule } from './settings/settings.controller.js';

@Global()
@Module({ providers: [AuditService], exports: [AuditService] })
class AuditModule {}

@Module({
  imports: [
    DbModule,
    AuditModule,
    // In-memory store: correct for a single API instance. Needs a shared store (Redis) if the API
    // is ever scaled to more than one container.
    ThrottlerModule.forRoot({
      throttlers: [{ name: 'default', ttl: 60_000, limit: 300 }],
      // The suite logs in hundreds of times from one address. Brute-force protection is still
      // tested through the per-account lockout, which does not depend on this module.
      skipIf: () => loadConfig().NODE_ENV === 'test',
    }),
    AuthModule,
    PlatformModule,
    StaffModule,
    // Before MembersModule: its routes must not be read as members/:id.
    ImportModule,
    MembersModule,
    ClassesModule,
    PaymentsModule,
    DashboardModule,
    SettingsModule,
    PortalModule,
    ScheduleModule,
    TermsModule,
    FeedbackModule,
    PlanChangesModule,
    FinanceModule,
    MailModule,
    SignupModule,
  ],
  controllers: [HealthController],
  providers: [
    // Order matters: throttle first (cheap), then authenticate, then open the DB context.
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_INTERCEPTOR, useClass: DbContextInterceptor },
  ],
})
export class AppModule {}
