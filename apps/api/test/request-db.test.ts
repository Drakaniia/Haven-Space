import { describe, expect, it } from 'vitest';

import type { Database } from '../src/db';
import type { Env } from '../src/env';
import { requireDb, runWithDb } from '../src/lib/db';

const tick = () => new Promise(resolve => setTimeout(resolve, 5));

describe('requireDb request scoping', () => {
  it('keeps each overlapping request on its own DB when they share one env', async () => {
    const env: Env = {};
    const dbA = { name: 'a' } as unknown as Database;
    const dbB = { name: 'b' } as unknown as Database;

    const seen = await Promise.all([
      runWithDb(dbA, async () => {
        await tick();
        return requireDb(env);
      }),
      runWithDb(dbB, async () => {
        await tick();
        return requireDb(env);
      }),
    ]);

    expect(seen).toEqual([dbA, dbB]);
    expect(() => requireDb(env)).toThrow('Database binding is not configured');
  });
});
