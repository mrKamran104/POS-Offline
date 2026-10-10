import { describe, expect, it } from 'vitest';
import { formatExpiryDateHyphen, posExpiryChip } from '@/lib/posPharmacy';

const formatDate = (v: string) => {
  // Mimic en-PK medium date without Intl variance in CI
  const [y, m, d] = String(v).slice(0, 10).split('-').map(Number);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${String(d).padStart(2, '0')} ${months[m - 1]} ${y}`;
};

describe('formatExpiryDateHyphen', () => {
  it('uses day-Mon-year with hyphens', () => {
    expect(formatExpiryDateHyphen('2026-08-31')).toBe('31-Aug-2026');
  });
});

describe('posExpiryChip', () => {
  it('shows date and remaining days on two logical parts', () => {
    // Relative future date — absolute dates go stale and falsely show (exp).
    const d = new Date();
    d.setUTCDate(d.getUTCDate() + 45);
    const iso = d.toISOString().slice(0, 10);
    const chip = posExpiryChip(iso, formatDate, 90);
    expect(chip?.daysLabel).toMatch(/^\(\d+d\)$/);
    expect(chip?.label).toBe(`${chip?.dateLabel} ${chip?.daysLabel}`);
  });

  it('marks expired with (exp)', () => {
    const chip = posExpiryChip('2020-01-01', formatDate, 30);
    expect(chip?.status).toBe('expired');
    expect(chip?.daysLabel).toBe('(exp)');
    expect(chip?.label).toBe('01-Jan-2020 (exp)');
  });
});
