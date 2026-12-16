export interface UserProfileRow {
  id: number;
  first_name: string;
  last_name: string;
  email: string;
  phone_number: string | null;
  avatar_url: string | null;
  role: 'boarder' | 'landlord' | 'admin';
  is_verified: number;
  email_verified: number;
  account_status: string;
  boarder_status: string | null;
  city: string | null;
  province: string | null;
  /** 1 when the account has a real password hash (Google signups store ''). */
  has_password: number;
  /** 1 when the account is linked to a Google identity. */
  google_connected: number;
  password_updated_at: string | null;
  created_at: string;
  updated_at: string;
}

export async function findUserProfileById(
  db: D1Database,
  userId: number
): Promise<UserProfileRow | null> {
  return await db
    .prepare(
      `
        SELECT
          u.id,
          u.first_name,
          u.last_name,
          u.email,
          u.phone_number,
          u.avatar_url,
          u.role,
          u.is_verified,
          u.email_verified,
          u.account_status,
          u.boarder_status,
          CASE WHEN u.password_hash <> '' THEN 1 ELSE 0 END AS has_password,
          CASE WHEN u.google_id IS NOT NULL THEN 1 ELSE 0 END AS google_connected,
          u.password_updated_at,
          lp.city,
          lp.province,
          u.created_at,
          u.updated_at
        FROM users u
        LEFT JOIN landlord_profiles lp ON lp.user_id = u.id
        WHERE u.id = ?
          AND u.deleted_at IS NULL
        LIMIT 1
      `
    )
    .bind(userId)
    .first<UserProfileRow>();
}

export async function updateUserProfile(
  db: D1Database,
  userId: number,
  role: UserProfileRow['role'],
  input: {
    firstName: string;
    lastName: string;
    phoneNumber: string | null;
    city: string | null;
    province: string | null;
  }
): Promise<void> {
  await db
    .prepare(
      `
        UPDATE users
        SET first_name = ?,
            last_name = ?,
            phone_number = ?,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
          AND deleted_at IS NULL
      `
    )
    .bind(input.firstName, input.lastName, input.phoneNumber, userId)
    .run();

  // City/province live on the landlord profile (only relevant for landlords).
  if (role === 'landlord') {
    await db
      .prepare(
        `
          INSERT INTO landlord_profiles (user_id, city, province)
          VALUES (?, ?, ?)
          ON CONFLICT(user_id) DO UPDATE SET
            city = excluded.city,
            province = excluded.province,
            updated_at = CURRENT_TIMESTAMP
        `
      )
      .bind(userId, input.city, input.province)
      .run();
  }
}

export async function updateUserAvatarUrl(
  db: D1Database,
  userId: number,
  avatarUrl: string
): Promise<void> {
  await db
    .prepare(
      `
        UPDATE users
        SET avatar_url = ?,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
          AND deleted_at IS NULL
      `
    )
    .bind(avatarUrl, userId)
    .run();
}
