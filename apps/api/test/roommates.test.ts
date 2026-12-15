import { describe, expect, it } from 'bun:test';
import { Database } from 'bun:sqlite';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { Env } from '../src/env';
import app from '../src/index';
import { computeMatch, type MatchProfile } from '../src/features/roommates/roommate-match';

/** Roommate Finder (issue #101): profiles, matching, requests, safety, messaging, joint apply. */

function runMigrations(db: Database): void {
  const dir = join(import.meta.dir, '..', 'migrations');
  for (const name of readdirSync(dir).filter(n => n.endsWith('.sql') && !n.includes('seed')).sort()) {
    db.exec(readFileSync(join(dir, name), 'utf8'));
  }
}

function createSqliteD1(db: Database): D1Database {
  const bound = (sql: string, values: unknown[]) => {
    const statement = db.prepare(sql);
    const run = () => {
      const result = statement.run(...(values as never[]));
      return {
        success: true,
        meta: { last_row_id: Number(result.lastInsertRowid ?? 0), changes: Number(result.changes ?? 0) },
        results: [],
      };
    };
    return {
      first: async <T>() => (statement.get(...(values as never[])) ?? null) as T | null,
      all: async <T>() => ({ results: statement.all(...(values as never[])) as T[] }),
      run: async () => run(),
      runSync: run,
    };
  };
  return {
    prepare: (sql: string) => ({ bind: (...values: unknown[]) => bound(sql, values) }),
    batch: async (statements: Array<{ runSync: () => unknown }>) =>
      db.transaction(() => statements.map(statement => statement.runSync()))(),
  } as unknown as D1Database;
}

function setup(): { sqlite: Database; env: Env } {
  const sqlite = new Database(':memory:');
  runMigrations(sqlite);
  sqlite.exec(`
    INSERT INTO users (id, first_name, last_name, email, password_hash, role, is_verified, email_verified, account_status)
    VALUES
      (1, 'Ada', 'Admin', 'admin@example.com', 'h', 'admin', 1, 1, 'active'),
      (2, 'Ana', 'One', 'a@example.com', 'h', 'boarder', 1, 1, 'active'),
      (3, 'Lara', 'Landlord', 'l@example.com', 'h', 'landlord', 1, 1, 'active'),
      (4, 'Bea', 'Two', 'b@example.com', 'h', 'boarder', 1, 1, 'active'),
      (5, 'Carl', 'Three', 'c@example.com', 'h', 'boarder', 1, 1, 'active'),
      (6, 'Dina', 'Four', 'd@example.com', 'h', 'boarder', 1, 1, 'active');
    INSERT INTO addresses (id, address_line_1, city, province) VALUES (5, '1 St', 'Manila', 'NCR');
    INSERT INTO properties (id, landlord_id, address_id, title, price, deposit, listing_moderation_status, status, gender_preference)
    VALUES (10, 3, 5, 'Flow House', 6500, 1500, 'published', 'available', 'female'),
           (11, 3, 5, 'Boys House', 4000, 1000, 'published', 'available', 'male');
    INSERT INTO rooms (id, property_id, landlord_id, room_number, title, price, deposit, capacity, occupied, status)
    VALUES (100, 10, 3, 'A1', 'A1', 5000, 1500, 2, 0, 'available'),
           (101, 10, 3, 'A2', 'A2', 5000, 1500, 2, 1, 'available'),
           (110, 11, 3, 'B1', 'B1', 4000, 1000, 4, 0, 'available');
  `);
  return {
    sqlite,
    env: { APP_ENV: 'test', APP_ORIGIN: 'http://localhost', JWT_SECRET: 's', DB: createSqliteD1(sqlite) } as unknown as Env,
  };
}

const call = (env: Env, method: string, path: string, user: string, body?: object) =>
  app.request(
    `http://localhost${path}`,
    {
      method,
      headers: { 'Content-Type': 'application/json', 'X-User-ID': user },
      body: body ? JSON.stringify(body) : undefined,
    },
    env
  );

const json = async (response: Response) => (await response.json()) as any;

const baseProfile = {
  display_name: 'Ana',
  birth_date: '2000-05-01',
  gender: 'female',
  occupation_type: 'student',
  school_or_workplace: 'UP Manila',
  preferred_city: 'Manila',
  budget_min: 3000,
  budget_max: 6000,
  preferred_roommate_gender: 'female',
  move_in_date: '2027-01-15',
  preferred_room_type: 'shared',
  max_roommates: 1,
  sleep_schedule: 'early',
  cleanliness: 'very',
  smoking: 'non_smoker',
  smoking_strict: true,
  environment: 'quiet',
  social: 'balanced',
  other_habits: '',
  about_me: 'Nursing student.',
};

async function createProfile(env: Env, user: string, overrides: object = {}) {
  const response = await call(env, 'PUT', '/api/roommates/profile', user, { ...baseProfile, ...overrides });
  expect(response.status).toBe(200);
}

/** Ana (2) and Bea (4) both female, compatible; returns their connection id. */
async function connectAnaAndBea(env: Env): Promise<number> {
  await createProfile(env, '2');
  await createProfile(env, '4', { display_name: 'Bea' });
  const sent = await json(await call(env, 'POST', '/api/roommates/requests', '2', { receiver_id: 4 }));
  expect((await call(env, 'POST', `/api/roommates/requests/${sent.data.id}/accept`, '4')).status).toBe(200);
  return sent.data.id;
}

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
    const pricey = computeMatch(ana, { ...ana, budget_min: 9000, budget_max: 12000 } as MatchProfile);
    expect(pricey.score).toBeLessThanOrEqual(80);
  });
});

describe('roommate profiles', () => {
  it('creates, updates, and deactivates a profile; rejects bad input and minors', async () => {
    const { env } = setup();
    expect((await call(env, 'GET', '/api/roommates/profile', '2')).status).toBe(200);
    await createProfile(env, '2');
    await createProfile(env, '2', { budget_max: 7000 });
    const own = await json(await call(env, 'GET', '/api/roommates/profile', '2'));
    expect(own.data.budget_max).toBe(7000);

    expect(
      (await call(env, 'PUT', '/api/roommates/profile', '2', { ...baseProfile, budget_min: 9000 })).status
    ).toBe(422);
    expect(
      (await call(env, 'PUT', '/api/roommates/profile', '2', { ...baseProfile, gender: 'robot' })).status
    ).toBe(422);
    expect(
      (await call(env, 'PUT', '/api/roommates/profile', '2', { ...baseProfile, birth_date: '2015-01-01' }))
        .status
    ).toBe(422);

    const off = await call(env, 'PATCH', '/api/roommates/profile/status', '2', { is_active: false });
    expect(off.status).toBe(200);
  });

  it('keeps landlords and admins out', async () => {
    const { env } = setup();
    expect((await call(env, 'GET', '/api/roommates/profile', '3')).status).toBe(403);
    expect((await call(env, 'PUT', '/api/roommates/profile', '1', baseProfile)).status).toBe(403);
  });
});

describe('discovery', () => {
  it('lists compatible, discoverable, active profiles only, with a score and no contact data', async () => {
    const { env } = setup();
    await createProfile(env, '2');
    await createProfile(env, '4', { display_name: 'Bea', social: 'outgoing' });
    await createProfile(env, '5', { display_name: 'Carl', gender: 'male', preferred_roommate_gender: 'any' });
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
    const { env } = setup();
    expect((await call(env, 'GET', '/api/roommates/discover', '2')).status).toBe(409);
  });
});

describe('requests and connections', () => {
  it('runs send → notify → accept → connected, and blocks self/duplicate requests', async () => {
    const { env, sqlite } = setup();
    await createProfile(env, '2');
    await createProfile(env, '4', { display_name: 'Bea' });

    expect((await call(env, 'POST', '/api/roommates/requests', '2', { receiver_id: 2 })).status).toBe(422);
    const sent = await call(env, 'POST', '/api/roommates/requests', '2', { receiver_id: 4 });
    expect(sent.status).toBe(201);
    expect((await call(env, 'POST', '/api/roommates/requests', '2', { receiver_id: 4 })).status).toBe(409);
    expect((await call(env, 'POST', '/api/roommates/requests', '4', { receiver_id: 2 })).status).toBe(409);

    const notes = sqlite.query("SELECT type FROM notifications WHERE user_id = 4").all() as any[];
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
    const accepted = sqlite.query("SELECT type FROM notifications WHERE user_id = 2").all() as any[];
    expect(accepted.map(n => n.type)).toEqual(['roommate_accepted']);
  });

  it('lets the sender cancel and the receiver reject, then allows a fresh request', async () => {
    const { env } = setup();
    await createProfile(env, '2');
    await createProfile(env, '4', { display_name: 'Bea' });
    const first = await json(await call(env, 'POST', '/api/roommates/requests', '2', { receiver_id: 4 }));
    expect((await call(env, 'POST', `/api/roommates/requests/${first.data.id}/cancel`, '4')).status).toBe(404);
    expect((await call(env, 'POST', `/api/roommates/requests/${first.data.id}/cancel`, '2')).status).toBe(200);

    const second = await json(await call(env, 'POST', '/api/roommates/requests', '2', { receiver_id: 4 }));
    expect((await call(env, 'POST', `/api/roommates/requests/${second.data.id}/reject`, '4')).status).toBe(200);
    expect((await call(env, 'POST', '/api/roommates/requests', '2', { receiver_id: 4 })).status).toBe(201);
  });

  it('refuses requests to inactive or ineligible profiles', async () => {
    const { env } = setup();
    await createProfile(env, '2');
    await createProfile(env, '4', { display_name: 'Bea' });
    await createProfile(env, '5', { display_name: 'Carl', gender: 'male', preferred_roommate_gender: 'any' });
    expect((await call(env, 'POST', '/api/roommates/requests', '2', { receiver_id: 5 })).status).toBe(422);
    await call(env, 'PATCH', '/api/roommates/profile/status', '4', { is_active: false });
    expect((await call(env, 'POST', '/api/roommates/requests', '2', { receiver_id: 4 })).status).toBe(404);
  });

  it('disconnects, notifies the other roommate, and closes the thread for sending', async () => {
    const { env, sqlite } = setup();
    const id = await connectAnaAndBea(env);
    const thread = await json(await call(env, 'POST', `/api/roommates/connections/${id}/thread`, '2'));
    const again = await json(await call(env, 'POST', `/api/roommates/connections/${id}/thread`, '4'));
    expect(again.data.thread_id).toBe(thread.data.thread_id);

    const sent = await call(env, 'POST', `/api/messages/threads/${thread.data.thread_id}/messages`, '4', {
      body: 'Hi roomie',
    });
    expect(sent.status).toBe(201);
    const inbox = await json(await call(env, 'GET', '/api/messages/threads', '2'));
    expect(inbox.data.map((t: any) => t.kind)).toEqual(['roommate']);
    expect((await json(await call(env, 'GET', '/api/messages/unread-count', '2'))).data.unread_count).toBe(1);

    expect((await call(env, 'DELETE', `/api/roommates/connections/${id}`, '2')).status).toBe(200);
    const ended = sqlite.query("SELECT type FROM notifications WHERE user_id = 4 AND type = 'roommate_disconnected'").all();
    expect(ended).toHaveLength(1);
    const blocked = await call(env, 'POST', `/api/messages/threads/${thread.data.thread_id}/messages`, '4', {
      body: 'Still there?',
    });
    expect(blocked.status).toBe(403);
    expect((await call(env, 'POST', `/api/roommates/connections/${id}/thread`, '2')).status).toBe(404);
  });

  it('keeps an outsider out of a roommate thread', async () => {
    const { env } = setup();
    const id = await connectAnaAndBea(env);
    const thread = await json(await call(env, 'POST', `/api/roommates/connections/${id}/thread`, '2'));
    expect((await call(env, 'GET', `/api/messages/threads/${thread.data.thread_id}`, '6')).status).toBe(403);
  });
});

describe('privacy and safety', () => {
  it('hides blocked boarders both ways, ends their connection, and refuses new requests', async () => {
    const { env } = setup();
    const id = await connectAnaAndBea(env);
    expect((await call(env, 'POST', '/api/roommates/blocks', '2', { user_id: 4 })).status).toBe(201);

    expect((await json(await call(env, 'GET', '/api/roommates/connections', '4'))).data).toEqual([]);
    expect((await json(await call(env, 'GET', '/api/roommates/discover', '4'))).data).toEqual([]);
    expect((await call(env, 'GET', '/api/roommates/profiles/2', '4')).status).toBe(404);
    expect((await call(env, 'POST', '/api/roommates/requests', '4', { receiver_id: 2 })).status).toBe(404);
    expect((await call(env, 'DELETE', `/api/roommates/connections/${id}`, '4')).status).toBe(404);

    expect((await call(env, 'DELETE', '/api/roommates/blocks/4', '2')).status).toBe(200);
    expect((await json(await call(env, 'GET', '/api/roommates/discover', '4'))).data).toHaveLength(1);
  });

  it('reports a profile; an admin hides it (audited) and it drops out of discovery', async () => {
    const { env, sqlite } = setup();
    await createProfile(env, '2');
    await createProfile(env, '4', { display_name: 'Bea' });
    expect(
      (await call(env, 'POST', '/api/roommates/reports', '2', { user_id: 4, reason: 'fake_profile' })).status
    ).toBe(201);
    expect((await call(env, 'POST', '/api/roommates/reports', '2', { user_id: 4, reason: 'nope' })).status).toBe(422);

    expect((await call(env, 'GET', '/api/admin/roommate-reports', '2')).status).toBe(403);
    const reports = await json(await call(env, 'GET', '/api/admin/roommate-reports', '1'));
    expect(reports.data).toHaveLength(1);

    const hide = await call(env, 'POST', `/api/admin/roommate-reports/${reports.data[0].id}/resolve`, '1', {
      action: 'hide',
    });
    expect(hide.status).toBe(200);
    expect((await json(await call(env, 'GET', '/api/roommates/discover', '2'))).data).toEqual([]);
    const audit = sqlite.query("SELECT action FROM admin_audit_log WHERE entity = 'roommate_report'").all() as any[];
    expect(audit.map(a => a.action)).toEqual(['roommate_profile_hidden']);

    expect((await call(env, 'POST', '/api/admin/roommate-profiles/4/unhide', '1')).status).toBe(200);
    expect((await json(await call(env, 'GET', '/api/roommates/discover', '2'))).data).toHaveLength(1);
  });

  it('stops a boarder from editing another profile or acting on others\' requests', async () => {
    const { env } = setup();
    const id = await connectAnaAndBea(env);
    expect((await call(env, 'DELETE', `/api/roommates/connections/${id}`, '6')).status).toBe(404);
    expect((await call(env, 'POST', `/api/roommates/requests/${id}/cancel`, '6')).status).toBe(404);
    // PUT only ever writes the caller's own row.
    await createProfile(env, '6', { display_name: 'Dina', user_id: 2 });
    const ana = await json(await call(env, 'GET', '/api/roommates/profile', '2'));
    expect(ana.data.display_name).toBe('Ana');
  });
});

describe('find a room together', () => {
  it('lists rooms with two free slots both may book, then applies only after both agree', async () => {
    const { env, sqlite } = setup();
    const id = await connectAnaAndBea(env);

    const rooms = await json(await call(env, 'GET', `/api/roommates/connections/${id}/rooms`, '2'));
    // A2 has one slot left; Boys House is male-only.
    expect(rooms.data.map((r: any) => r.room_id)).toEqual([100]);

    expect(
      (await call(env, 'POST', `/api/roommates/connections/${id}/proposals`, '2', { room_id: 101 })).status
    ).toBe(422);
    const proposal = await json(
      await call(env, 'POST', `/api/roommates/connections/${id}/proposals`, '2', { room_id: 100 })
    );
    expect(
      (await call(env, 'POST', `/api/roommates/connections/${id}/proposals`, '4', { room_id: 100 })).status
    ).toBe(409);
    // Nothing is submitted yet.
    expect(sqlite.query('SELECT COUNT(*) AS n FROM applications').get()).toEqual({ n: 0 });

    // The proposer cannot accept for both.
    expect((await call(env, 'POST', `/api/roommates/proposals/${proposal.data.id}/accept`, '2')).status).toBe(403);
    expect((await call(env, 'POST', `/api/roommates/proposals/${proposal.data.id}/accept`, '4')).status).toBe(200);
    expect((await call(env, 'POST', `/api/roommates/proposals/${proposal.data.id}/accept`, '4')).status).toBe(409);

    const apps = sqlite
      .query('SELECT id, boarder_id, status, roommate_proposal_id FROM applications ORDER BY boarder_id')
      .all() as any[];
    expect(apps.map(a => [a.boarder_id, a.status, a.roommate_proposal_id])).toEqual([
      [2, 'pending', proposal.data.id],
      [4, 'pending', proposal.data.id],
    ]);

    const mine = await json(await call(env, 'GET', '/api/boarder/applications', '2'));
    expect(mine.data[0].roommate_name).toBe('Bea Two');

    // The landlord decides the pair as one.
    expect(
      (await call(env, 'PATCH', `/api/landlord/applications/${apps[0].id}/status`, '3', { status: 'accepted' }))
        .status
    ).toBe(200);
    const decided = sqlite.query('SELECT status FROM applications ORDER BY boarder_id').all() as any[];
    expect(decided.map(a => a.status)).toEqual(['accepted', 'accepted']);
  });

  it('withdraws both members when one roommate withdraws, and leaves solo applications alone', async () => {
    const { env, sqlite } = setup();
    const id = await connectAnaAndBea(env);
    const solo = await call(env, 'POST', '/api/boarder/applications', '6', { room_id: 101, message: 'Solo please' });
    expect(solo.status).toBe(201);
    const proposal = await json(
      await call(env, 'POST', `/api/roommates/connections/${id}/proposals`, '4', { room_id: 100 })
    );
    await call(env, 'POST', `/api/roommates/proposals/${proposal.data.id}/accept`, '2');
    const app2 = sqlite.query('SELECT id FROM applications WHERE boarder_id = 2').get() as any;

    expect((await call(env, 'DELETE', `/api/boarder/applications/${app2.id}`, '2')).status).toBe(200);
    const rows = sqlite.query('SELECT boarder_id, status FROM applications ORDER BY boarder_id').all() as any[];
    expect(rows).toEqual([
      { boarder_id: 2, status: 'cancelled' },
      { boarder_id: 4, status: 'cancelled' },
      { boarder_id: 6, status: 'pending' },
    ]);
  });

  it('withdraws the partner when one roommate confirms a different room', async () => {
    const { env, sqlite } = setup();
    const id = await connectAnaAndBea(env);
    const proposal = await json(
      await call(env, 'POST', `/api/roommates/connections/${id}/proposals`, '2', { room_id: 100 })
    );
    await call(env, 'POST', `/api/roommates/proposals/${proposal.data.id}/accept`, '4');

    const solo = await json(await call(env, 'POST', '/api/boarder/applications', '2', { room_id: 101, message: 'Solo' }));
    await call(env, 'PATCH', `/api/landlord/applications/${solo.data.id}/status`, '3', { status: 'accepted' });
    expect(
      (await call(env, 'POST', `/api/boarder/applications/${solo.data.id}/confirm`, '2', { payment_method: 'cash' }))
        .status
    ).toBe(200);

    const joint = sqlite
      .query('SELECT boarder_id, status FROM applications WHERE roommate_proposal_id = ? ORDER BY boarder_id')
      .all(proposal.data.id) as any[];
    expect(joint).toEqual([
      { boarder_id: 2, status: 'cancelled' },
      { boarder_id: 4, status: 'cancelled' },
    ]);
    expect(
      sqlite.query("SELECT COUNT(*) AS n FROM notifications WHERE user_id = 4 AND title = 'Joint application withdrawn'").get()
    ).toEqual({ n: 1 });
  });

  it('lets the other roommate decline and the proposer cancel', async () => {
    const { env } = setup();
    const id = await connectAnaAndBea(env);
    const first = await json(await call(env, 'POST', `/api/roommates/connections/${id}/proposals`, '2', { room_id: 100 }));
    expect((await call(env, 'POST', `/api/roommates/proposals/${first.data.id}/decline`, '2')).status).toBe(403);
    expect((await call(env, 'POST', `/api/roommates/proposals/${first.data.id}/decline`, '4')).status).toBe(200);
    const second = await json(await call(env, 'POST', `/api/roommates/connections/${id}/proposals`, '2', { room_id: 100 }));
    expect((await call(env, 'POST', `/api/roommates/proposals/${second.data.id}/cancel`, '2')).status).toBe(200);
  });
});
