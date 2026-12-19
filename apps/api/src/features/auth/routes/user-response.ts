import type { Database } from '../../../db';
import { determineBoarderStatus, type UserAccountRow } from '../../users/repositories';

export async function formatUserResponse(db: Database, user: UserAccountRow, newlyCreated = false) {
  const response: Record<string, unknown> = {
    id: Number(user.id),
    user_id: Number(user.id),
    first_name: user.first_name,
    last_name: user.last_name,
    email: user.email,
    role: user.role,
    is_verified: Boolean(user.is_verified),
    email_verified: Boolean(user.email_verified),
    account_status: user.account_status,
    avatar_url: user.avatar_url,
    phone_number: user.phone_number,
    // Settings decides Google vs password from these; the hash and Google ID
    // never leave the server (spec `settings-signin-method`).
    has_password: Boolean(user.password_hash),
    google_connected: Boolean(user.google_id),
    verification_status:
      user.role === 'landlord' ? (user.is_verified ? 'approved' : 'pending') : null,
  };

  if (user.role === 'boarder') {
    response.boarder_status = newlyCreated
      ? 'new'
      : await determineBoarderStatus(db, Number(user.id));
  }

  return response;
}

export function validatePhilippinePhone(value: string): boolean {
  const clean = value.replace(/\D/g, '');

  return /^(63|0)?9\d{9}$/.test(clean);
}
