import { afterEach, describe, expect, it } from 'vitest';

import { computeMatch, type MatchProfile } from '../src/features/roommates/roommate-match';
import { baseProfile, call, createProfile, json, setup, teardown } from './roommates.fixtures';

afterEach(teardown);

/** Issue #112: social profile fields, two-way scoring, privacy toggles, saved profiles. */

describe('two-way compatibility', () => {
  const ana = baseProfile as unknown as MatchProfile;

  it('leaves unshared criteria out instead of counting them as mismatches', () => {
    const withDrinking = { ...ana, drinking: 'never' } as MatchProfile;
    const unknown = { ...ana, drinking: null, smoking: 'prefer_not_to_say' } as MatchProfile;
    const match = computeMatch(withDrinking, unknown);
    expect(match.score).toBe(100);
    expect(match.breakdown.map(row => row.key)).not.toContain('drinking');
    expect(match.breakdown.map(row => row.key)).not.toContain('smoking');
  });

  it("scores each person's habit against the other's stated preference", () => {
    const nightOwl = { ...ana, sleep_schedule: 'night' } as MatchProfile;
    // Habits differ; with no preference this is a habit-vs-habit mismatch.
    expect(computeMatch(ana, nightOwl).breakdown.find(r => r.key === 'sleep')!.factor).toBe(0);
    // Ana wants a night owl and the night owl wants an early bird: both wishes are met.
    const wantsNight = { ...ana, preferred_sleep_schedule: 'night' } as MatchProfile;
    const wantsEarly = { ...nightOwl, preferred_sleep_schedule: 'early' } as MatchProfile;
    expect(
      computeMatch(wantsNight, wantsEarly).breakdown.find(r => r.key === 'sleep')!.factor
    ).toBe(1);
  });

  it('counts shared interests case-insensitively and explains them', () => {
    const a = { ...ana, interests: ['Music', 'Gaming', 'Reading'] } as MatchProfile;
    const b = { ...ana, interests: ['music', 'gaming', 'Hiking'] } as MatchProfile;
    const match = computeMatch(a, b);
    expect(match.shared_interests).toEqual(['music', 'gaming']);
    const row = match.breakdown.find(r => r.key === 'interests')!;
    expect(row.factor).toBeCloseTo(2 / 3);
    expect(row.verdict).toBe('Fair match');
    expect(match.score).toBeLessThan(100);
  });
});

describe('social profile API', () => {
  it('validates new fields and stores interests de-duplicated', async () => {
    const { env } = await setup();
    const bad = await call(env, 'PUT', '/api/roommates/profile', '2', {
      ...baseProfile,
      pets: 'dragons',
    });
    expect(bad.status).toBe(422);
    expect((await json(bad)).details.field).toBe('pets');

    await createProfile(env, '2', {
      interests: ['Music', ' music ', 'Custom   hobby'],
      availability_status: 'looking_for_room',
      drinking: 'prefer_not_to_say',
    });
    const own = await json(await call(env, 'GET', '/api/roommates/profile', '2'));
    expect(own.data.interests).toEqual(['Music', 'Custom hobby']);
    expect(own.data.availability_status).toBe('looking_for_room');
    expect(own.data.pets).toBeNull();
  });

  it('drops hidden age and gender from responses and from gender filtering', async () => {
    const { env } = await setup();
    await createProfile(env, '2');
    await createProfile(env, '4', { display_name: 'Bea', show_age: false, show_gender: false });

    const card = (await json(await call(env, 'GET', '/api/roommates/discover', '2'))).data[0];
    expect(card.user_id).toBe(4);
    expect(card.age).toBeNull();
    expect(card.gender).toBeNull();
    const full = await json(await call(env, 'GET', '/api/roommates/profiles/4', '2'));
    expect(full.data.age).toBeNull();
    expect(full.data).not.toHaveProperty('birth_date');

    const filtered = await json(
      await call(env, 'GET', '/api/roommates/discover?gender=female', '2')
    );
    expect(filtered.data).toHaveLength(0);
  });

  it('removes "not looking" profiles from discovery and blocks new requests to them', async () => {
    const { env } = await setup();
    await createProfile(env, '2');
    await createProfile(env, '4', { display_name: 'Bea', availability_status: 'not_looking' });
    expect((await json(await call(env, 'GET', '/api/roommates/discover', '2'))).data).toHaveLength(
      0
    );
    expect((await call(env, 'GET', '/api/roommates/profiles/4', '2')).status).toBe(404);
    expect(
      (await call(env, 'POST', '/api/roommates/requests', '2', { receiver_id: 4 })).status
    ).toBe(404);
  });

  it('saves profiles idempotently, privately, and lists them via discover?saved=1', async () => {
    const { env, pg } = await setup();
    await createProfile(env, '2');
    await createProfile(env, '4', { display_name: 'Bea' });
    await createProfile(env, '6', { display_name: 'Dina' });
    await createProfile(env, '5', { display_name: 'Carl', gender: 'male' });

    expect((await call(env, 'PUT', '/api/roommates/saved/4', '2')).status).toBe(200);
    expect((await call(env, 'PUT', '/api/roommates/saved/4', '2')).status).toBe(200);
    expect((await call(env, 'PUT', '/api/roommates/saved/2', '2')).status).toBe(404);
    // Ineligible (gender preference) profiles cannot be saved either.
    expect((await call(env, 'PUT', '/api/roommates/saved/5', '2')).status).toBe(404);

    const rows = (await pg.query('SELECT * FROM roommate_saved_profiles')).rows;
    expect(rows).toHaveLength(1);
    const notes = (await pg.query('SELECT 1 FROM notifications WHERE user_id = 4')).rows;
    expect(notes).toHaveLength(0);

    const saved = await json(await call(env, 'GET', '/api/roommates/discover?saved=1', '2'));
    expect(saved.data.map((card: any) => card.user_id)).toEqual([4]);
    expect(saved.data[0].saved).toBe(true);
    const full = await json(await call(env, 'GET', '/api/roommates/profiles/4', '2'));
    expect(full.data.saved).toBe(true);

    expect((await call(env, 'DELETE', '/api/roommates/saved/4', '2')).status).toBe(200);
    expect(
      (await json(await call(env, 'GET', '/api/roommates/discover?saved=1', '2'))).data
    ).toHaveLength(0);
  });
});
