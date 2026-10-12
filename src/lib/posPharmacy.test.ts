import { describe, expect, it } from 'vitest';
import {
  formatExpiryDateHyphen,
  posExpiryChip,
  scorePharmacyLookupMatch,
  sortPharmacyLookupByRelevance,
} from '@/lib/posPharmacy';
import type { Product } from '@/types/pos';

function stub(partial: Partial<Product> & { id: string; name: string }): Product {
  return {
    sku: partial.sku || partial.id,
    sellingPrice: 0,
    costPrice: 0,
    stock: 1,
    category: '',
    ...partial,
  } as Product;
}

const formatDate = (v: string) => {
  // Mimic en-PK medium date without Intl variance in CI
  const [y, m, d] = String(v).slice(0, 10).split('-').map(Number);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${String(d).padStart(2, '0')} ${months[m - 1]} ${y}`;
};

describe('scorePharmacyLookupMatch (brand-first)', () => {
  it('ranks brand prefix above generic contains', () => {
    const brand = stub({ id: '1', name: 'Panadol', genericName: 'Paracetamol' });
    const saltHit = stub({ id: '2', name: 'Other Brand', genericName: 'Pantoprazole' });
    expect(scorePharmacyLookupMatch(brand, 'pana')).toBeLessThan(
      scorePharmacyLookupMatch(saltHit, 'pana')
    );
  });

  it('sorts brand-first in lookup list', () => {
    const list = [
      stub({ id: 'a', name: 'Zyrtec', genericName: 'Cetirizine' }),
      stub({ id: 'b', name: 'Panadol Extra', genericName: 'Paracetamol' }),
      stub({ id: 'c', name: 'Other', genericName: 'Pantoprazole' }),
    ];
    const sorted = sortPharmacyLookupByRelevance(list, 'pan');
    expect(sorted.map((p) => p.id)).toEqual(['b', 'c', 'a']);
  });
});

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
