import { z } from 'zod';

/** A member (or guardian, for a kid) asks to move to another plan; the desk decides. */
export const planChangeSchema = z.object({ personId: z.uuid(), toPlanId: z.uuid() });
export type PlanChangeInput = z.infer<typeof planChangeSchema>;
export const rejectPlanChangeSchema = z.object({ note: z.string().trim().min(1).max(200) });

export type PlanChangeRow = {
  id: string;
  personId: string;
  personName: string;
  fromPlanName: string | null;
  toPlanName: string;
  status: 'pending' | 'approved' | 'rejected';
  note: string | null;
  createdAt: string;
  /** End of the current plan's minimum stay, if still running — shown before approving. */
  commitmentEndsOn: string | null;
};
