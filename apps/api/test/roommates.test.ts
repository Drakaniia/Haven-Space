import { afterEach, describe, expect, it } from 'vitest';

import { computeMatch, type MatchProfile } from '../src/features/roommates/roommate-match';
import {
  baseProfile,
  call,
  connectAnaAndBea,
  createProfile,
  json,
  setup,
  teardown,
} from './roommates.fixtures';

afterEach(teardown);

/** Roommate Finder (issue #101): profiles, matching, requests, safety, messaging, joint apply. */

describe('compatibility scoring', () => {
  const ana = baseProfile as unknown as MatchProfile;

  it('scores identical preferences 100% with reasons, and stays within 0..100', () => {
    const match = computeMatch(ana, { ...ana });
    expect(match.eligible).toBe(true);
    expect(match.score).toBe(100);
    expect(match.reasons.length).toBeGreaterThan(0);
  });

  it('treats gender preference as eligibility, both ways', () => {
    const male = { ...ana, gender: 'male', preferred_roommate_gender: 'any' } as MatchProfile;
    expect(computeMatch(ana, male).eligible).toBe(false);
    expect(computeMatch(male, ana).eligible).toBe(false);
  });

  it('treats strict smoking as eligibility, loose smoking as score only', () => {
    const smoker = { ...ana, smoking: 'smoker', smoking_strict: false } as MatchProfile;
    expect(computeMatch(ana, smoker).eligible).toBe(false);
    const loose = { ...ana, smoking_strict: false } as MatchProfile;
    const result = computeMatch(loose, { ...smoker });
    expect(result.eligible).toBe(true);
    expect(result.score).toBeLessThan(100);
  });

  it('weights location and budget heavily', () => {
    const elsewhere = computeMatch(ana, { ...ana, preferred_city: 'Cebu' } as MatchProfile);
    const lifestyle = computeMatch(ana, { ...ana, social: 'outgoing' } as MatchProfile);
    expect(elsewhere.score).toBeLessThan(lifestyle.score);
    const pricey = computeMatch(ana, {
      ...ana,
      budget_min: 9000,
      budget_max: 12000,
    } as MatchProfile);
    expect(pricey.score).toBeLessThanOrEqual(80);
  });
});

describe('roommate profiles', () => {
  it('creates, updates, and deactivates a profile; rejects bad input and minors', async () => {
    const { env } = await setup();
    expect((await call(env, 'GET', '/api/roommates/profile', '2')).status).toBe(200);
    await createProfile(env, '2');
    await createProfile(env, '2', { budget_max: 7000 });
    const own = await json(await call(env, 'GET', '/api/roommates/profile', '2'));
    expect(own.data.budget_max).toBe(7000);

    expect(
      (await call(env, 'PUT', '/api/roommates/profile', '2', { ...baseProfile, budget_min: 9000 }))
        .status
    ).toBe(422);
    expect(
      (await call(env, 'PUT', '/api/roommates/profile', '2', { ...baseProfile, gender: 'robot' }))
        .status
    ).toBe(422);
    expect(
      (
        await call(env, 'PUT', '/api/roommates/profile', '2', {
          ...baseProfile,
          birth_date: '2015-01-01',
        })
      ).status
    ).toBe(422);

    const off = await call(env, 'PATCH', '/api/roommates/profile/status', '2', {
      is_active: false,
    });
    expect(off.status).toBe(200);
  });

  it('keeps landlords and admins out', async () => {
    const { env } = await setup();
    expect((await call(env, 'GET', '/api/roommates/profile', '3')).status).toBe(403);
    expect((await call(env, 'PUT', '/api/roommates/profile', '1', baseProfile)).status).toBe(403);
  });
});

describe('discovery', () => {
  it('lists compatible, discoverable, active profiles only, with a score and no contact data', async () => {
    const { env } = await setup();
    await createProfile(env, '2');
    await createProfile(env, '4', { display_name: 'Bea', social: 'outgoing' });
    await createProfile(env, '5', {
      display_name: 'Carl',
      gender: 'male',
      preferred_roommate_gender: 'any',
    });
    await createProfile(env, '6', { display_name: 'Dina', is_discoverable: false });

    const found = await json(await call(env, 'GET', '/api/roommates/discover', '2'));
    expect(found.data.map((p: any) => p.user_id)).toEqual([4]);
    expect(found.data[0].compatibility).toBeGreaterThan(0);
    expect(JSON.stringify(found.data)).not.toContain('@example.com');
    expect(found.data[0].birth_date).toBeUndefined();

    const filtered = await json(await call(env, 'GET', '/api/roommates/discover?city=Cebu', '2'));
    expect(filtered.data).toEqual([]);

    await call(env, 'PATCH', '/api/roommates/profile/status', '4', { is_active: false });
    expect((await json(await call(env, 'GET', '/api/roommates/discover', '2'))).data).toEqual([]);
  });

  it('requires the viewer to have a profile', async () => {
    const { env } = await setup();
    expect((await call(env, 'GET', '/api/roommates/discover', '2')).status).toBe(409);
  });
});

describe('requests and connections', () => {
  it('runs send → notify → accept → connected, and blocks self/duplicate requests', async () => {
    const { env, pg } = await setup();
    await createProfile(env, '2');
    await createProfile(env, '4', { display_name: 'Bea' });

    expect(
      (await call(env, 'POST', '/api/roommates/requests', '2', { receiver_id: 2 })).status
    ).toBe(422);
    const sent = await call(env, 'POST', '/api/roommates/requests', '2', { receiver_id: 4 });
    expect(sent.status).toBe(201);
    expect(
      (await call(env, 'POST', '/api/roommates/requests', '2', { receiver_id: 4 })).status
    ).toBe(409);
    expect(
      (await call(env, 'POST', '/api/roommates/requests', '4', { receiver_id: 2 })).status
    ).toBe(409);

    const notes = (await pg.query('SELECT type FROM notifications WHERE user_id = 4'))
      .rows as any[];
    expect(notes.map(n => n.type)).toEqual(['roommate_request']);

    const id = (await json(sent)).data.id;
    // Only the receiver can accept; the sender can only cancel.
    expect((await call(env, 'POST', `/api/roommates/requests/${id}/accept`, '2')).status).toBe(404);
    expect((await call(env, 'POST', `/api/roommates/requests/${id}/accept`, '4')).status).toBe(200);
    expect((await call(env, 'POST', `/api/roommates/requests/${id}/accept`, '4')).status).toBe(409);

    for (const user of ['2', '4']) {
      const connections = await json(await call(env, 'GET', '/api/roommates/connections', user));
      expect(connections.data).toHaveLength(1);
    }
    const accepted = (await pg.query('SELECT type FROM notifications WHERE user_id = 2'))
      .rows as any[];
    expect(accepted.map(n => n.type)).toEqual(['roommate_accepted']);
  });

  it('lets the sender cancel and the receiver reject, then allows a fresh request', async () => {
    const { env } = await setup();
    await createProfile(env, '2');
    await createProfile(env, '4', { display_name: 'Bea' });
    const first = await json(
      await call(env, 'POST', '/api/roommates/requests', '2', { receiver_id: 4 })
    );
    expect(
      (await call(env, 'POST', `/api/roommates/requests/${first.data.id}/cancel`, '4')).status
    ).toBe(404);
    expect(
      (await call(env, 'POST', `/api/roommates/requests/${first.data.id}/cancel`, '2')).status
    ).toBe(200);

    const second = await json(
      await call(env, 'POST', '/api/roommates/requests', '2', { receiver_id: 4 })
    );
    expect(
      (await call(env, 'POST', `/api/roommates/requests/${second.data.id}/reject`, '4')).status
    ).toBe(200);
    expect(
      (await call(env, 'POST', '/api/roommates/requests', '2', { receiver_id: 4 })).status
    ).toBe(201);
  });

  it('refuses requests to inactive or ineligible profiles', async () => {
    const { env } = await setup();
    await createProfile(env, '2');
    await createProfile(env, '4', { display_name: 'Bea' });
    await createProfile(env, '5', {
      display_name: 'Carl',
      gender: 'male',
      preferred_roommate_gender: 'any',
    });
    expect(
      (await call(env, 'POST', '/api/roommates/requests', '2', { receiver_id: 5 })).status
    ).toBe(422);
    await call(env, 'PATCH', '/api/roommates/profile/status', '4', { is_active: false });
    expect(
      (await call(env, 'POST', '/api/roommates/requests', '2', { receiver_id: 4 })).status
    ).toBe(404);
  });

  it('disconnects, notifies the other roommate, and closes the thread for sending', async () => {
    const { env, pg } = await setup();
    const id = await connectAnaAndBea(env);
    const thread = await json(
      await call(env, 'POST', `/api/roommates/connections/${id}/thread`, '2')
    );
    const again = await json(
      await call(env, 'POST', `/api/roommates/connections/${id}/thread`, '4')
    );
    expect(again.data.thread_id).toBe(thread.data.thread_id);

    const sent = await call(
      env,
      'POST',
      `/api/messages/threads/${thread.data.thread_id}/messages`,
      '4',
      {
        body: 'Hi roomie',
      }
    );
    expect(sent.status).toBe(201);
    const inbox = await json(await call(env, 'GET', '/api/messages/threads', '2'));
    expect(inbox.data.map((t: any) => t.kind)).toEqual(['roommate']);
    expect(
      (await json(await call(env, 'GET', '/api/messages/unread-count', '2'))).data.unread_count
    ).toBe(1);

    expect((await call(env, 'DELETE', `/api/roommates/connections/${id}`, '2')).status).toBe(200);
    const ended = (
      await pg.query(
        "SELECT type FROM notifications WHERE user_id = 4 AND type = 'roommate_disconnected'"
      )
    ).rows;
    expect(ended).toHaveLength(1);
    const blocked = await call(
      env,
      'POST',
      `/api/messages/threads/${thread.data.thread_id}/messages`,
      '4',
      {
        body: 'Still there?',
      }
    );
    expect(blocked.status).toBe(403);
    expect((await call(env, 'POST', `/api/roommates/connections/${id}/thread`, '2')).status).toBe(
      404
    );
  });

  it('keeps an outsider out of a roommate thread', async () => {
    const { env } = await setup();
    const id = await connectAnaAndBea(env);
    const thread = await json(
      await call(env, 'POST', `/api/roommates/connections/${id}/thread`, '2')
    );
    expect(
      (await call(env, 'GET', `/api/messages/threads/${thread.data.thread_id}`, '6')).status
    ).toBe(403);
  });
});
