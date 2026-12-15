import { test, expect } from 'bun:test';
import { getApiBaseUrl } from '../../src/shared/api/config';

test('getApiBaseUrl returns the production URL outside the browser', () => {
  expect(getApiBaseUrl()).toBe('https://haven-space-api.ovpcasss.workers.dev');
});
