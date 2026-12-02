import { describe, expect, it } from 'vitest';
import { billingOf, DEFAULT_RULES } from '../src/common/billing.js';

const member = { planId: 'p', billingDay: 10, joinedOn: '2026-09-03' };

describe('billingOf', () => {
  it('starts at the joining month when nothing was ever covered', () => {
    expect(billingOf(member, [], '2026-09-01')).toMatchObject({
      nextPeriod: '2026-09',
      nextDue: '2026-09-10',
      status: 'paid',
    });
  });

  it('walks the status through pending, grace, overdue and inactive', () => {
    const at = (today: string) => billingOf(member, [], today).status;
    expect(at('2026-09-02')).toBe('paid'); // 8 days before
    expect(at('2026-09-03')).toBe('pending'); // 7 days before
    expect(at('2026-09-15')).toBe('pending'); // 5 days late: still inside the grace
    expect(at('2026-09-16')).toBe('overdue'); // 6 days late
    expect(at('2026-11-09')).toBe('overdue'); // 60 days late
    expect(at('2026-11-10')).toBe('inactive'); // 61
  });

  it('counts a gap between payments as owed', () => {
    const b = billingOf(
      member,
      [
        { month: '2026-09', months: 1 },
        { month: '2026-11', months: 1 },
      ],
      '2026-11-20',
    );
    expect(b.nextPeriod).toBe('2026-10');
    expect(b.status).toBe('overdue');
  });

  it('treats waivers and pauses as covered months', () => {
    const b = billingOf(
      member,
      [
        { month: '2026-09', months: 1 },
        { month: '2026-10', months: 2 }, // not charged
        { month: '2026-12', months: 3 }, // quarterly payment
      ],
      '2026-12-01',
    );
    expect(b).toMatchObject({ nextPeriod: '2027-03', status: 'paid' });
  });

  it('follows the gym rules', () => {
    const strict = { ...DEFAULT_RULES, graceDays: 0 };
    expect(billingOf(member, [], '2026-09-11', strict).status).toBe('overdue');
    expect(billingOf(member, [], '2026-09-11').daysLate).toBe(1);
  });

  it('has nothing to owe without a plan', () => {
    expect(billingOf({ ...member, planId: null }, [], '2026-12-01').status).toBe('no_plan');
  });
});
