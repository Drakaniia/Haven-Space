import { expect, test } from 'vitest';

import {
  PRICE_OPTIONS,
  priceOptions,
  priceRangeValue,
} from '../../src/features/rooms/components/find-a-room-helpers';

test('price filters from a Haven AI link map to a select value', () => {
  expect(priceRangeValue()).toBe('any');
  expect(priceRangeValue(undefined, 5000)).toBe('0-5000');
  expect(priceRangeValue(3000, 5000)).toBe('3000-5000');
  expect(priceRangeValue(8000)).toBe('8000+');
});

test('a range that is not a preset gets its own option', () => {
  expect(priceOptions('3000-5000')).toBe(PRICE_OPTIONS);
  expect(priceOptions('0-4500').at(-1)).toEqual({ value: '0-4500', label: '₱0 – ₱4,500' });
  expect(priceOptions('6000+').at(-1)).toEqual({ value: '6000+', label: '₱6,000 and up' });
});
