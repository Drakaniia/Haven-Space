import { afterEach, describe, expect, it } from 'vitest';

import { call, connectAnaAndBea, createProfile, json, setup, teardown } from './roommates.fixtures';

afterEach(teardown);

describe('privacy and safety', () => {
  it('hides blocked boarders both ways, ends their connection, and refuses new requests', async () => {
    const { env } = await setup();
    const id = await connectAnaAndBea(env);
    expect((await call(env, 'POST', '/api/roommates/blocks', '2', { user_id: 4 })).status).toBe(
      201
    );

    expect((await json(await call(env, 'GET', '/api/roommates/connections', '4'))).data).toEqual(
      []
    );
    expect((await json(await call(env, 'GET', '/api/roommates/discover', '4'))).data).toEqual([]);
    expect((await call(env, 'GET', '/api/roommates/profiles/2', '4')).status).toBe(404);
    expect(
      (await call(env, 'POST', '/api/roommates/requests', '4', { receiver_id: 2 })).status
    ).toBe(404);
    expect((await call(env, 'DELETE', `/api/roommates/connections/${id}`, '4')).status).toBe(404);

    expect((await call(env, 'DELETE', '/api/roommates/blocks/4', '2')).status).toBe(200);
    expect((await json(await call(env, 'GET', '/api/roommates/discover', '4'))).data).toHaveLength(
      1
    );
  });

  it('reports a profile; an admin hides it (audited) and it drops out of discovery', async () => {
    const { env, pg } = await setup();
    await createProfile(env, '2');
    await createProfile(env, '4', { display_name: 'Bea' });
    expect(
      (
        await call(env, 'POST', '/api/roommates/reports', '2', {
          user_id: 4,
          reason: 'fake_profile',
        })
      ).status
    ).toBe(201);
    expect(
      (await call(env, 'POST', '/api/roommates/reports', '2', { user_id: 4, reason: 'nope' }))
        .status
    ).toBe(422);

    expect((await call(env, 'GET', '/api/admin/roommate-reports', '2')).status).toBe(403);
    const reports = await json(await call(env, 'GET', '/api/admin/roommate-reports', '1'));
    expect(reports.data).toHaveLength(1);

    const hide = await call(
      env,
      'POST',
      `/api/admin/roommate-reports/${reports.data[0].id}/resolve`,
      '1',
      {
        action: 'hide',
      }
    );
    expect(hide.status).toBe(200);
    expect((await json(await call(env, 'GET', '/api/roommates/discover', '2'))).data).toEqual([]);
    const audit = (
      await pg.query("SELECT action FROM admin_audit_log WHERE entity = 'roommate_report'")
    ).rows as any[];
    expect(audit.map(a => a.action)).toEqual(['roommate_profile_hidden']);

    expect((await call(env, 'POST', '/api/admin/roommate-profiles/4/unhide', '1')).status).toBe(
      200
    );
    expect((await json(await call(env, 'GET', '/api/roommates/discover', '2'))).data).toHaveLength(
      1
    );
  });

  it("stops a boarder from editing another profile or acting on others' requests", async () => {
    const { env } = await setup();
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
    const { env, pg } = await setup();
    const id = await connectAnaAndBea(env);

    const rooms = await json(await call(env, 'GET', `/api/roommates/connections/${id}/rooms`, '2'));
    // A2 has one slot left; Boys House is male-only.
    expect(rooms.data.map((r: any) => r.room_id)).toEqual([100]);

    expect(
      (await call(env, 'POST', `/api/roommates/connections/${id}/proposals`, '2', { room_id: 101 }))
        .status
    ).toBe(422);
    const proposal = await json(
      await call(env, 'POST', `/api/roommates/connections/${id}/proposals`, '2', { room_id: 100 })
    );
    expect(
      (await call(env, 'POST', `/api/roommates/connections/${id}/proposals`, '4', { room_id: 100 }))
        .status
    ).toBe(409);
    // Nothing is submitted yet.
    expect((await pg.query('SELECT COUNT(*)::int AS n FROM applications')).rows[0]).toEqual({
      n: 0,
    });

    // The proposer cannot accept for both.
    expect(
      (await call(env, 'POST', `/api/roommates/proposals/${proposal.data.id}/accept`, '2')).status
    ).toBe(403);
    expect(
      (await call(env, 'POST', `/api/roommates/proposals/${proposal.data.id}/accept`, '4')).status
    ).toBe(200);
    expect(
      (await call(env, 'POST', `/api/roommates/proposals/${proposal.data.id}/accept`, '4')).status
    ).toBe(409);

    const apps = (
      await pg.query(
        'SELECT id, boarder_id, status, roommate_proposal_id FROM applications ORDER BY boarder_id'
      )
    ).rows as any[];
    expect(apps.map(a => [a.boarder_id, a.status, a.roommate_proposal_id])).toEqual([
      [2, 'pending', proposal.data.id],
      [4, 'pending', proposal.data.id],
    ]);

    const mine = await json(await call(env, 'GET', '/api/boarder/applications', '2'));
    expect(mine.data[0].roommate_name).toBe('Bea Two');

    // The landlord decides the pair as one.
    expect(
      (
        await call(env, 'PATCH', `/api/landlord/applications/${apps[0].id}/status`, '3', {
          status: 'accepted',
        })
      ).status
    ).toBe(200);
    const decided = (await pg.query('SELECT status FROM applications ORDER BY boarder_id'))
      .rows as any[];
    expect(decided.map(a => a.status)).toEqual(['accepted', 'accepted']);
  });

  it('withdraws both members when one roommate withdraws, and leaves solo applications alone', async () => {
    const { env, pg } = await setup();
    const id = await connectAnaAndBea(env);
    const solo = await call(env, 'POST', '/api/boarder/applications', '6', {
      room_id: 101,
      message: 'Solo please',
    });
    expect(solo.status).toBe(201);
    const proposal = await json(
      await call(env, 'POST', `/api/roommates/connections/${id}/proposals`, '4', { room_id: 100 })
    );
    await call(env, 'POST', `/api/roommates/proposals/${proposal.data.id}/accept`, '2');
    const app2 = (await pg.query('SELECT id FROM applications WHERE boarder_id = 2'))
      .rows[0] as any;

    expect((await call(env, 'DELETE', `/api/boarder/applications/${app2.id}`, '2')).status).toBe(
      200
    );
    const rows = (await pg.query('SELECT boarder_id, status FROM applications ORDER BY boarder_id'))
      .rows as any[];
    expect(rows).toEqual([
      { boarder_id: 2, status: 'cancelled' },
      { boarder_id: 4, status: 'cancelled' },
      { boarder_id: 6, status: 'pending' },
    ]);
  });

  it('withdraws the partner when one roommate confirms a different room', async () => {
    const { env, pg } = await setup();
    const id = await connectAnaAndBea(env);
    const proposal = await json(
      await call(env, 'POST', `/api/roommates/connections/${id}/proposals`, '2', { room_id: 100 })
    );
    await call(env, 'POST', `/api/roommates/proposals/${proposal.data.id}/accept`, '4');

    const solo = await json(
      await call(env, 'POST', '/api/boarder/applications', '2', { room_id: 101, message: 'Solo' })
    );
    await call(env, 'PATCH', `/api/landlord/applications/${solo.data.id}/status`, '3', {
      status: 'accepted',
    });
    expect(
      (
        await call(env, 'POST', `/api/boarder/applications/${solo.data.id}/confirm`, '2', {
          payment_method: 'cash',
        })
      ).status
    ).toBe(200);

    const joint = (
      await pg.query(
        'SELECT boarder_id, status FROM applications WHERE roommate_proposal_id = $1 ORDER BY boarder_id',
        [proposal.data.id]
      )
    ).rows as any[];
    expect(joint).toEqual([
      { boarder_id: 2, status: 'cancelled' },
      { boarder_id: 4, status: 'cancelled' },
    ]);
    expect(
      (
        await pg.query(
          "SELECT COUNT(*)::int AS n FROM notifications WHERE user_id = 4 AND title = 'Joint application withdrawn'"
        )
      ).rows[0]
    ).toEqual({ n: 1 });
  });

  it('lets the other roommate decline and the proposer cancel', async () => {
    const { env } = await setup();
    const id = await connectAnaAndBea(env);
    const first = await json(
      await call(env, 'POST', `/api/roommates/connections/${id}/proposals`, '2', { room_id: 100 })
    );
    expect(
      (await call(env, 'POST', `/api/roommates/proposals/${first.data.id}/decline`, '2')).status
    ).toBe(403);
    expect(
      (await call(env, 'POST', `/api/roommates/proposals/${first.data.id}/decline`, '4')).status
    ).toBe(200);
    const second = await json(
      await call(env, 'POST', `/api/roommates/connections/${id}/proposals`, '2', { room_id: 100 })
    );
    expect(
      (await call(env, 'POST', `/api/roommates/proposals/${second.data.id}/cancel`, '2')).status
    ).toBe(200);
  });
});
