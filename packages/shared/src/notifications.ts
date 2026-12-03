import { z } from 'zod';

/** E-mail kinds. Access, reset, payment and report mails are transactional; "we miss you" is off
 * by default and only turned on by the gym (no promotional mail without consent). */
export const EMAIL_TYPES = [
  'access',
  'password_reset',
  'payment_reminder',
  'payment_overdue',
  'report_decision',
  'we_miss_you',
] as const;
export type EmailType = (typeof EMAIL_TYPES)[number];

export const notificationSettingsSchema = z.object({
  access: z.boolean(),
  password_reset: z.boolean(),
  payment_reminder: z.boolean(),
  payment_overdue: z.boolean(),
  report_decision: z.boolean(),
  we_miss_you: z.boolean(),
  /** Days before the due date the reminder goes out. */
  reminderDaysBefore: z.number().int().min(1).max(14),
  /** Days without attendance before "we miss you". */
  weMissYouDays: z.number().int().min(7).max(90),
});
export type NotificationSettings = z.infer<typeof notificationSettingsSchema>;

export const DEFAULT_NOTIFICATIONS: NotificationSettings = {
  access: true,
  password_reset: true,
  payment_reminder: true,
  payment_overdue: true,
  report_decision: true,
  // Built but off until the gym records attendance consistently (decided 2026-12-02).
  we_miss_you: false,
  reminderDaysBefore: 3,
  weMissYouDays: 21,
};

export type EmailLogRow = {
  id: string;
  type: EmailType;
  to: string;
  subject: string;
  /** Only for the test outbox (dev/staging). */
  body: string | null;
  status: 'sent' | 'logged' | 'skipped' | 'failed';
  error: string | null;
  createdAt: string;
};

export type NotificationsView = {
  /** resend = sending; log = test outbox; off = nothing leaves the app. */
  mode: 'resend' | 'log' | 'off';
  settings: NotificationSettings;
  recent: EmailLogRow[];
};

export const forgotPasswordSchema = z.object({ email: z.email().trim().toLowerCase().max(254) });
