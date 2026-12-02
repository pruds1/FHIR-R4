import { maskIdentifier, nextBackoffMs } from './index';

describe('shared helpers', () => {
  it('masks identifiers while keeping the last four characters', () => {
    expect(maskIdentifier('MRN10001')).toBe('••••0001');
    expect(maskIdentifier('123')).toBe('••••');
    expect(maskIdentifier('')).toBe('');
  });

  it('computes capped exponential backoff', () => {
    expect(nextBackoffMs(0, 2000, 60000)).toBe(2000);
    expect(nextBackoffMs(1, 2000, 60000)).toBe(4000);
    expect(nextBackoffMs(2, 2000, 60000)).toBe(8000);
    expect(nextBackoffMs(10, 2000, 60000)).toBe(60000);
  });
});
