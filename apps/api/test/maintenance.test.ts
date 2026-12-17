import { describe, expect, it } from 'vitest';

import app from '../src/index';
import { createMemoryR2 } from './memory-r2';
import { setup } from './payments.fixtures';

// Users: 2 boarder (tenant of property 10), 3 owner, 4 unrelated landlord, 7 other boarder,
// 8 co-manager (added per test).
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

async function ctx() {
  const base = await setup();
  const priv = createMemoryR2();
  const env = { ...base.env, PRIVATE_FILES: priv.bucket, PUBLIC_FILES: createMemoryR2().bucket };

  await base.pg.exec(`
    INSERT INTO users (id, first_name, last_name, email, password_hash, role, is_verified, email_verified, account_status)
    VALUES (8, 'Co', 'Manager', 'co@example.com', 'hash', 'landlord', true, true, 'active');
  `);

  const call = (user: number, path: string, init: RequestInit = {}) =>
    app.request(
      `http://localhost${path}`,
      { ...init, headers: { 'X-User-ID': String(user), ...(init.headers ?? {}) } },
      env
    );
  const create = (user: number, data: Record<string, unknown>, photos: File[] = []) => {
    const form = new FormData();

    form.set(
      'data',
      JSON.stringify({
        title: 'Leaking tap',
        description: 'Drips all night',
        category: 'plumbing',
        location: 'my_room',
        priority: 'medium',
        ...data,
      })
    );
    photos.forEach(p => form.append('photos', p));

    return call(user, '/api/boarder/maintenance', { method: 'POST', body: form });
  };
  const patch = (user: number, id: number, body: unknown) =>
    call(user, `/api/landlord/maintenance/${id}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  const comment = (user: number, side: string, id: number, body: string) => {
    const form = new FormData();

    form.set('body', body);

    return call(user, `/api/${side}/maintenance/${id}/comments`, { method: 'POST', body: form });
  };
  const notes = async (user: number) =>
    (
      await base.pg.query<{ type: string }>(
        'SELECT type FROM notifications WHERE user_id = $1 ORDER BY id',
        [user]
      )
    ).rows.map(r => r.type);

  return { ...base, env, call, create, patch, comment, notes };
}

type Json = { data: any; counts?: any; error?: string };
const json = async (r: Response) => (await r.json()) as Json;

describe('maintenance requests', () => {
  it('links room vs shared locations and stores photos privately', async () => {
    const t = await ctx();
    try {
      const png = new File([PNG], 'leak.png', { type: 'image/png' });
      const room = await json(await t.create(2, {}, [png]));

      expect(room.data.reference).toMatch(/^MR-\d{6}$/);
      expect(room.data.room_id).toBe(100);
      expect(room.data.status).toBe('submitted');
      expect(room.data.allowed_actions).toEqual(['cancelled']);

      const shared = await t.create(2, { location: 'kitchen', priority: 'urgent' });
      const sharedBody = await json(shared);

      expect(sharedBody.data.room_id).toBeNull();
      expect(sharedBody.data.property_id).toBe(10);

      // validation
      expect((await t.create(2, { category: 'other' })).status).toBe(400);
      expect((await t.create(2, { location: 'other' })).status).toBe(400);
      expect((await t.create(7, {})).status).toBe(201); // other boarder has own tenancy
      const fake = new File([new Uint8Array([1, 2, 3, 4])], 'x.png', { type: 'image/png' });
      expect((await t.create(2, {}, [fake])).status).toBe(400);
      expect((await t.create(5, {})).status).toBeGreaterThanOrEqual(401);

      // photo read: private route
      const url = new URL(room.data.photos[0].url);
      expect(url.pathname).toMatch(/^\/files\/private\/maintenance\/2\//);
      expect((await t.call(2, url.pathname)).status).toBe(200);
      expect((await t.call(3, url.pathname)).status).toBe(200);
      expect((await t.call(7, url.pathname)).status).toBe(404);
      expect((await t.call(4, url.pathname)).status).toBe(404);
      const anon = await app.request(`http://localhost${url.pathname}`, {}, t.env);
      expect(anon.status).toBe(401);

      // no billing side effects
      const pay = await t.pg.query<{ n: number }>('SELECT count(*)::int n FROM payments');
      expect(pay.rows[0].n).toBe(0);
    } finally {
      await t.close();
    }
  });

  it('requires an active tenancy', async () => {
    const t = await ctx();
    try {
      await t.pg.exec(`UPDATE applications SET status = 'cancelled' WHERE boarder_id = 2`);
      expect((await t.create(2, {})).status).toBe(403);
    } finally {
      await t.close();
    }
  });

  it('runs the landlord flow with notifications, history and scope rules', async () => {
    const t = await ctx();
    try {
      await t.pg.exec(
        `INSERT INTO property_access (property_id, landlord_id, granted_by) VALUES (10, 8, 3)`
      );
      const created = await json(await t.create(2, { priority: 'urgent' }));
      const id = created.data.id as number;

      // owner + co-manager notified (new + urgent), boarder not
      expect(await t.notes(3)).toEqual(['maintenance_new', 'maintenance_urgent']);
      expect(await t.notes(8)).toEqual(['maintenance_new', 'maintenance_urgent']);
      expect(await t.notes(2)).toEqual([]);

      // scope: unrelated landlord, other boarder, boarder-on-landlord route
      expect((await t.call(4, `/api/landlord/maintenance/${id}`)).status).toBe(404);
      expect((await t.call(7, `/api/boarder/maintenance/${id}`)).status).toBe(404);
      expect((await t.call(2, `/api/landlord/maintenance/${id}`)).status).toBe(403);
      expect((await t.patch(2, id, { status: 'acknowledged' })).status).toBe(403);
      expect((await t.patch(4, id, { status: 'acknowledged' })).status).toBe(404);
      expect((await json(await t.call(4, '/api/landlord/maintenance'))).data).toHaveLength(0);

      // transitions
      expect((await t.patch(3, id, { status: 'resolved' })).status).toBe(409);
      expect((await t.patch(3, id, { status: 'submitted' })).status).toBe(400);
      expect((await t.patch(3, id, { status: 'rejected' })).status).toBe(400);
      expect((await t.patch(3, id, { status: 'acknowledged' })).status).toBe(200);
      expect((await t.patch(8, id, { status: 'in_progress' })).status).toBe(200);
      const done = await json(await t.patch(3, id, { status: 'resolved', note: 'Fixed washer' }));

      expect(done.data.status).toBe('resolved');
      expect(done.data.resolution_note).toBe('Fixed washer');
      expect(done.data.resolved_at).toBeTruthy();
      expect(done.data.allowed_actions).toEqual([]);
      expect(done.data.history.map((h: any) => h.to_status)).toEqual([
        'submitted',
        'acknowledged',
        'in_progress',
        'resolved',
      ]);
      expect((await t.patch(3, id, { status: 'in_progress' })).status).toBe(409); // no reopen
      expect(await t.notes(2)).toEqual([
        'maintenance_status',
        'maintenance_status',
        'maintenance_status',
      ]);

      // boarder cannot cancel a resolved request; comments after resolve allowed
      expect(
        (await t.call(2, `/api/boarder/maintenance/${id}/cancel`, { method: 'POST' })).status
      ).toBe(409);
      expect((await t.comment(2, 'boarder', id, 'Thanks')).status).toBe(201);
      expect(await t.notes(3)).toContain('maintenance_comment');
      expect((await t.comment(3, 'landlord', id, 'Welcome')).status).toBe(201);
      expect((await t.notes(2)).at(-1)).toBe('maintenance_comment');
      expect((await t.notes(3)).filter(n => n === 'maintenance_comment')).toHaveLength(1);

      // list + counts, history after access removed
      const list = await json(await t.call(8, '/api/landlord/maintenance?status=resolved'));
      expect(list.data).toHaveLength(1);
      expect(list.counts.total).toBe(1);
      await t.pg.exec(`UPDATE property_access SET removed_at = now() WHERE landlord_id = 8`);
      expect((await t.call(8, `/api/landlord/maintenance/${id}`)).status).toBe(404);
      const own = await json(await t.call(2, `/api/boarder/maintenance/${id}`));
      expect(own.data.history.some((h: any) => h.actor_name === 'Co Manager')).toBe(true);
    } finally {
      await t.close();
    }
  });

  it('rejects with a reason and lets the boarder cancel early', async () => {
    const t = await ctx();
    try {
      const a = (await json(await t.create(2, {}))).data.id as number;
      const b = (await json(await t.create(2, {}))).data.id as number;

      await t.patch(3, a, { status: 'rejected', note: 'Not our responsibility' });
      expect(
        (await json(await t.call(2, `/api/boarder/maintenance/${a}`))).data.rejection_reason
      ).toBe('Not our responsibility');
      expect((await t.notes(2))[0]).toBe('maintenance_status');

      const cancelled = await t.call(2, `/api/boarder/maintenance/${b}/cancel`, { method: 'POST' });
      expect((await json(cancelled)).data.status).toBe('cancelled');
      expect((await t.comment(3, 'landlord', b, 'x')).status).toBe(409);
      expect((await t.patch(3, b, { status: 'acknowledged' })).status).toBe(409);
    } finally {
      await t.close();
    }
  });
});
