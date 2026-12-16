import { describe, expect, it } from 'bun:test';
import { compare } from 'bcryptjs';
import { Database } from 'bun:sqlite';

import { signJwt } from '../src/lib/auth';
import app from '../src/index';
import { createEnv, runMigrations, seedAccountData } from './account.fixtures';

describe('account, profile, password, and onboarding routes', () => {
  it('changes an authenticated user password', async () => {
    const sqlite = new Database(':memory:');
    runMigrations(sqlite);
    await seedAccountData(sqlite);

    const response = await app.request(
      'http://localhost/auth/change-password',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-User-ID': '2',
        },
        body: JSON.stringify({
          current_password: 'OldPass123',
          new_password: 'NewPass123',
        }),
      },
      createEnv(sqlite)
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ message: 'Password updated successfully' });

    const row = sqlite
      .prepare('SELECT password_hash, password_updated_at FROM users WHERE id = 2')
      .get() as {
      password_hash: string;
      password_updated_at: string | null;
    };
    expect(await compare('NewPass123', row.password_hash)).toBe(true);
    expect(row.password_updated_at).not.toBeNull();
  });

  it('stores, verifies, resends, and consumes password reset requests', async () => {
    const sqlite = new Database(':memory:');
    runMigrations(sqlite);
    await seedAccountData(sqlite);
    const env = createEnv(sqlite);

    const forgot = await app.request(
      'http://localhost/auth/forgot-password',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'boarder@example.com' }),
      },
      env
    );
    const forgotBody = (await forgot.json()) as { request_id: number; reset_code: string };

    expect(forgot.status).toBe(200);
    expect(forgotBody.reset_code).toMatch(/^\d{6}$/);

    const verify = await app.request(
      'http://localhost/auth/verify-reset-code',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'boarder@example.com', code: forgotBody.reset_code }),
      },
      env
    );

    expect(verify.status).toBe(200);
    expect(await verify.json()).toEqual({
      message: 'Reset code verified successfully',
      valid: true,
      user_id: 2,
      request_id: forgotBody.request_id,
    });

    const resend = await app.request(
      'http://localhost/auth/resend-reset-code',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'boarder@example.com' }),
      },
      env
    );
    const resendBody = (await resend.json()) as { request_id: number; reset_code: string };

    expect(resend.status).toBe(200);
    expect(resendBody.request_id).toBe(forgotBody.request_id);
    expect(resendBody.reset_code).toMatch(/^\d{6}$/);

    const reset = await app.request(
      'http://localhost/auth/reset-password',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'boarder@example.com',
          request_id: resendBody.request_id,
          new_password: 'ResetPass123',
        }),
      },
      env
    );

    expect(reset.status).toBe(200);
    expect(await reset.json()).toEqual({ message: 'Password has been reset successfully' });

    const row = sqlite
      .prepare('SELECT password_hash, password_updated_at FROM users WHERE id = 2')
      .get() as {
      password_hash: string;
      password_updated_at: string | null;
    };
    expect(await compare('ResetPass123', row.password_hash)).toBe(true);
    expect(row.password_updated_at).not.toBeNull();
    expect(
      sqlite
        .prepare('SELECT is_used FROM password_reset_requests WHERE id = ?')
        .get(resendBody.request_id) as { is_used: number }
    ).toEqual({ is_used: 1 });
  });

  it('refreshes auth cookies and clears them on logout', async () => {
    const sqlite = new Database(':memory:');
    runMigrations(sqlite);
    await seedAccountData(sqlite);
    const refreshToken = await signJwt({ user_id: 2 }, 'test-secret', 60 * 60);

    const refresh = await app.request(
      'http://localhost/auth/refresh-token',
      {
        method: 'POST',
        headers: { Cookie: `refresh_token=${refreshToken}` },
      },
      createEnv(sqlite)
    );
    const refreshBody = (await refresh.json()) as { success: boolean; access_token: string };

    expect(refresh.status).toBe(200);
    expect(refreshBody.success).toBe(true);
    expect(refreshBody.access_token).toBeTruthy();
    expect(refresh.headers.get('Set-Cookie')).toContain('access_token=');

    const logout = await app.request(
      'http://localhost/auth/logout',
      { method: 'POST' },
      createEnv(sqlite)
    );

    expect(logout.status).toBe(200);
    expect(await logout.json()).toEqual({
      success: true,
      message: 'Logged out successfully',
    });
    expect(logout.headers.get('Set-Cookie')).toContain('Max-Age=0');
  });
});
