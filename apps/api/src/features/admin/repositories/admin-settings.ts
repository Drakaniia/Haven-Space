import type { AdminSettings } from '@haven-space/contracts/admin';

const settingDefaults: AdminSettings = {
  maintenance_message: '',
  terms_version: '1.0',
  privacy_version: '1.0',
  platform_fee_percent: '5.00',
  notify_admin_new_landlord: '0',
};

export const allowedAdminSettingKeys = Object.keys(settingDefaults);

export async function getAdminSettings(db: D1Database): Promise<AdminSettings> {
  const rows = await db
    .prepare(
      `
        SELECT setting_key, setting_value
        FROM platform_settings
      `
    )
    .bind()
    .all<{ setting_key: string; setting_value: string }>();
  const settings: AdminSettings = { ...settingDefaults };

  for (const row of rows.results) {
    if (allowedAdminSettingKeys.includes(row.setting_key)) {
      settings[row.setting_key] = row.setting_value;
    }
  }

  return settings;
}

export async function upsertAdminSetting(
  db: D1Database,
  key: string,
  value: string
): Promise<void> {
  await db
    .prepare(
      `
        INSERT INTO platform_settings (setting_key, setting_value, updated_at)
        VALUES (?, ?, CURRENT_TIMESTAMP)
        ON CONFLICT(setting_key) DO UPDATE SET
          setting_value = excluded.setting_value,
          updated_at = CURRENT_TIMESTAMP
      `
    )
    .bind(key, value)
    .run();
}
