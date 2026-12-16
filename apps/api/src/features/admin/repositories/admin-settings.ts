import { sql } from 'drizzle-orm';

import type { AdminSettings } from '@haven-space/contracts/admin';

import { platformSettings, type Database } from '../../../db';

const settingDefaults: AdminSettings = {
  maintenance_message: '',
  terms_version: '1.0',
  privacy_version: '1.0',
  platform_fee_percent: '5.00',
  notify_admin_new_landlord: '0',
};

export const allowedAdminSettingKeys = Object.keys(settingDefaults);

export async function getAdminSettings(db: Database): Promise<AdminSettings> {
  const rows = await db
    .select({
      setting_key: platformSettings.setting_key,
      setting_value: platformSettings.setting_value,
    })
    .from(platformSettings);
  const settings: AdminSettings = { ...settingDefaults };

  for (const row of rows) {
    if (allowedAdminSettingKeys.includes(row.setting_key)) {
      settings[row.setting_key] = row.setting_value;
    }
  }

  return settings;
}

export async function upsertAdminSetting(db: Database, key: string, value: string): Promise<void> {
  await db
    .insert(platformSettings)
    .values({
      setting_key: key,
      setting_value: value,
      updated_at: sql`CURRENT_TIMESTAMP`,
    })
    .onConflictDoUpdate({
      target: platformSettings.setting_key,
      set: {
        setting_value: value,
        updated_at: sql`CURRENT_TIMESTAMP`,
      },
    });
}
