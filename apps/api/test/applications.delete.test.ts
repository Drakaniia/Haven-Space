import { describe, expect, it } from 'bun:test';

import app from '../src/index';
import { applicationDetail, boarderUser, createSequenceEnv } from './applications.fixtures';

describe('application read routes', () => {
  it('deletes a boarder application with the PHP response shape', async () => {
    const capturedBinds: unknown[][] = [];
    const response = await app.request(
      'http://localhost/api/boarder/applications/20',
      {
        method: 'DELETE',
        headers: { 'X-User-ID': '7' },
      },
      createSequenceEnv(
        [
          { first: boarderUser },
          { first: applicationDetail },
          { run: { success: true, meta: { last_row_id: 0, changes: 1 }, results: [] } },
        ],
        capturedBinds
      )
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ message: 'Application deleted successfully' });
    expect(capturedBinds).toEqual([[7], [20], [20]]);
  });

  it('returns PHP-compatible delete errors for missing and invalid applications', async () => {
    const missingResponse = await app.request(
      'http://localhost/api/boarder/applications/404',
      {
        method: 'DELETE',
        headers: { 'X-User-ID': '7' },
      },
      createSequenceEnv([{ first: boarderUser }, { first: null }])
    );
    const invalidIdResponse = await app.request(
      'http://localhost/api/boarder/applications/not-a-number',
      {
        method: 'DELETE',
        headers: { 'X-User-ID': '7' },
      },
      createSequenceEnv([{ first: boarderUser }])
    );

    expect(missingResponse.status).toBe(403);
    expect(await missingResponse.json()).toEqual({ error: 'Application not found' });

    expect(invalidIdResponse.status).toBe(403);
    expect(await invalidIdResponse.json()).toEqual({ error: 'Application not found' });
  });

  it('blocks withdrawing a confirmed application (state machine)', async () => {
    const response = await app.request(
      'http://localhost/api/boarder/applications/20',
      {
        method: 'DELETE',
        headers: { 'X-User-ID': '7' },
      },
      createSequenceEnv([
        { first: boarderUser },
        { first: { ...applicationDetail, status: 'confirmed' } },
      ])
    );

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error: 'This application can no longer be withdrawn. Contact your landlord for assistance.',
    });
  });

  it('blocks withdrawing an already-ended application (state machine)', async () => {
    const response = await app.request(
      'http://localhost/api/boarder/applications/20',
      {
        method: 'DELETE',
        headers: { 'X-User-ID': '7' },
      },
      createSequenceEnv([
        { first: boarderUser },
        { first: { ...applicationDetail, status: 'rejected' } },
      ])
    );

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error: 'This application can no longer be withdrawn. Contact your landlord for assistance.',
    });
  });

  it('marks a withdrawn application as cancelled before soft-deleting it', async () => {
    const capturedBinds: unknown[][] = [];
    const response = await app.request(
      'http://localhost/api/boarder/applications/20',
      {
        method: 'DELETE',
        headers: { 'X-User-ID': '7' },
      },
      createSequenceEnv(
        [
          { first: boarderUser },
          { first: { ...applicationDetail, status: 'accepted' } },
          { run: { success: true, meta: { last_row_id: 0, changes: 1 }, results: [] } },
        ],
        capturedBinds
      )
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ message: 'Application deleted successfully' });
    expect(capturedBinds).toEqual([[7], [20], [20]]);
  });

  it('rejects delete when the boarder does not own the application', async () => {
    const capturedBinds: unknown[][] = [];
    const response = await app.request(
      'http://localhost/api/boarder/applications/20',
      {
        method: 'DELETE',
        headers: { 'X-User-ID': '7' },
      },
      createSequenceEnv(
        [{ first: boarderUser }, { first: { ...applicationDetail, boarder_id: 99 } }],
        capturedBinds
      )
    );

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: 'Unauthorized' });
    expect(capturedBinds).toEqual([[7], [20]]);
  });
});
