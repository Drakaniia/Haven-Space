/**
 * One-off: copies files still hosted on UploadThing into R2 and rewrites the stored URLs.
 *
 *   DATABASE_URL=... API_ORIGIN=https://haven-space-api.<acct>.workers.dev \
 *     tsx scripts/migrate-uploadthing-to-r2.ts [--apply] [--staging]
 *
 * Dry run unless `--apply`. Needs `wrangler login`. Safe to re-run: migrated rows no longer
 * match the UploadThing host. Old files are not deleted from UploadThing.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Pool } from 'pg';

type Target = {
  table: string;
  column: string;
  keyColumn?: string;
  ownerColumn?: string;
  visibility: 'public' | 'private';
  purpose: string;
};

const TARGETS: Target[] = [
  { table: 'users', column: 'avatar_url', visibility: 'public', purpose: 'avatar' },
  { table: 'landlord_profiles', column: 'avatar_url', visibility: 'public', purpose: 'avatar' },
  { table: 'property_photos', column: 'photo_url', visibility: 'public', purpose: 'listing-photo' },
  { table: 'room_photos', column: 'photo_url', visibility: 'public', purpose: 'room-photo' },
  {
    table: 'landlord_verification_documents',
    column: 'file_url',
    keyColumn: 'file_key',
    ownerColumn: 'user_id',
    visibility: 'private',
    purpose: 'verification',
  },
  {
    table: 'message_attachments',
    column: 'file_url',
    keyColumn: 'file_key',
    visibility: 'private',
    purpose: 'message',
  },
  {
    table: 'payment_submissions',
    column: 'proof_url',
    visibility: 'private',
    purpose: 'payment-proof',
  },
  { table: 'utility_bills', column: 'image_url', visibility: 'private', purpose: 'payment-proof' },
];

const UPLOADTHING_HOST = /^https:\/\/([a-z0-9-]+\.)?(utfs\.io|ufs\.sh)\//i;
const apply = process.argv.includes('--apply');
const staging = process.argv.includes('--staging');
const apiOrigin = (process.env.API_ORIGIN ?? '').replace(/\/$/, '');

if (!process.env.DATABASE_URL || !apiOrigin) {
  throw new Error('Set DATABASE_URL and API_ORIGIN');
}

const bucketName = (visibility: Target['visibility']) =>
  `haven-space-${visibility}${staging ? '-staging' : ''}`;

async function copyToR2(
  url: string,
  target: Target,
  ownerId: number
): Promise<{ key: string; newUrl: string }> {
  const response = await fetch(url);

  if (!response.ok) throw new Error(`download ${response.status}`);

  const ext = /\.([a-z0-9]{1,8})(?:\?|$)/i.exec(new URL(url).pathname)?.[1]?.toLowerCase() ?? 'bin';
  // Owner-only files (verification) need the real owner in the key; the rest are matched by URL.
  const key = `${target.purpose}/${ownerId}/${crypto.randomUUID()}.${ext}`;
  const file = join(mkdtempSync(join(tmpdir(), 'ut2r2-')), `f.${ext}`);

  writeFileSync(file, Buffer.from(await response.arrayBuffer()));
  execFileSync(
    'pnpm',
    [
      'exec',
      'wrangler',
      'r2',
      'object',
      'put',
      `${bucketName(target.visibility)}/${key}`,
      '--file',
      file,
      '--content-type',
      response.headers.get('content-type') ?? 'application/octet-stream',
      '--remote',
    ],
    { stdio: 'inherit', shell: process.platform === 'win32' }
  );

  return { key, newUrl: `${apiOrigin}/files/${target.visibility}/${key}` };
}

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
let migrated = 0;
let failed = 0;

for (const target of TARGETS) {
  const { rows } = await pool.query<{ id: number; url: string; owner: number | null }>(
    `SELECT id, ${target.column} AS url, ${target.ownerColumn ?? 'NULL'} AS owner FROM ${
      target.table
    } WHERE ${target.column} ~* '^https://([a-z0-9-]+\\.)?(utfs\\.io|ufs\\.sh)/'`
  );

  for (const row of rows) {
    if (!UPLOADTHING_HOST.test(row.url)) continue;
    console.log(`${apply ? 'copy' : 'would copy'} ${target.table}#${row.id} ${row.url}`);

    if (!apply) continue;

    try {
      const { key, newUrl } = await copyToR2(row.url, target, row.owner ?? 0);
      const sets = [
        `${target.column} = $1`,
        ...(target.keyColumn ? [`${target.keyColumn} = $2`] : []),
      ];

      await pool.query(
        `UPDATE ${target.table} SET ${sets.join(', ')} WHERE id = $${sets.length + 1}`,
        [newUrl, ...(target.keyColumn ? [key] : []), row.id]
      );
      migrated += 1;
    } catch (error) {
      failed += 1;
      console.error(`FAILED ${target.table}#${row.id}:`, error);
    }
  }
}

console.log(
  `${apply ? 'migrated' : 'dry run, would migrate'}: ${
    apply ? migrated : 'see list'
  }, failed: ${failed}`
);
await pool.end();
