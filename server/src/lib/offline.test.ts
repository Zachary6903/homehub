import { describe, expect, it } from 'vitest';
import { isNoInternet } from './offline.js';

describe('isNoInternet', () => {
  it('recognises a failed DNS lookup from fetch', async () => {
    const e = await fetch('http://homehub-offline-test.invalid/').catch((x) => x);
    expect(isNoInternet(e)).toBe(true);
  });
  it('recognises wrapped network errors and timeouts', () => {
    const inner = Object.assign(new Error('connect ENETUNREACH'), { code: 'ENETUNREACH' });
    expect(isNoInternet(Object.assign(new Error('Could not connect'), { cause: inner }))).toBe(true);
    expect(isNoInternet(Object.assign(new Error('timed out'), { name: 'TimeoutError' }))).toBe(true);
  });
  it('does not treat a provider refusal as offline', () => {
    expect(isNoInternet(new Error('Calendar link returned 404'))).toBe(false);
    expect(isNoInternet(new Error('The server rejected the username or password'))).toBe(false);
  });
});
