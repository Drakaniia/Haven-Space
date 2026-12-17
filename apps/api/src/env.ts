import type { Database } from './db';

export interface Env {
  APP_ENV?: string;
  APP_DEBUG?: string;
  APP_ORIGIN?: string;
  APP_BASE_URL?: string;
  ALLOWED_ORIGINS?: string;
  JWT_SECRET?: string;
  JWT_EXPIRATION?: string;
  REFRESH_TOKEN_EXPIRATION?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  GOOGLE_REDIRECT_URI?: string;
  GEMINI_API_KEY?: string;
  /** Emails that become admin on Google sign-in (comma-separated). See `lib/bootstrap-admin`. */
  BOOTSTRAP_ADMIN_EMAILS?: string;
  HYPERDRIVE?: Hyperdrive;
  /** In-memory PGlite Drizzle instance injected by Vitest suites. */
  TEST_DB?: Database;
  /** R2 bucket for publicly readable files (listing photos, avatars). */
  PUBLIC_FILES?: R2Bucket;
  /** R2 bucket for access-checked files (maintenance, verification, payment proofs, messages). */
  PRIVATE_FILES?: R2Bucket;
}
