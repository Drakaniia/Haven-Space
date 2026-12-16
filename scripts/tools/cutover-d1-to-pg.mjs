import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';

const args = process.argv.slice(2);
const hasFlag = flag => args.includes(flag);
const getArg = (flag, fallback) => {
  const idx = args.indexOf(flag);
  return idx !== -1 && args[idx + 1] ? args[idx + 1] : fallback;
};

const dumpPath = resolve(getArg('--input', 'd1-dump.sql'));
const apply = hasFlag('--apply');
const yes = hasFlag('--yes');
const skipExport = hasFlag('--skip-export');
const skipChecks = hasFlag('--skip-checks');

if (!process.env.DATABASE_URL) {
  console.error(
    'Error: DATABASE_URL is not set. Export your production Postgres URL first:\n' +
      '  PowerShell: $env:DATABASE_URL="postgresql://..."\n' +
      '  Bash:       export DATABASE_URL="postgresql://..."'
  );
  process.exit(1);
}

// Node `pg-connection-string` treats `sslrootcert=system` as a literal file path (`ENOENT: open 'system'`).
const dbUrl = new URL(process.env.DATABASE_URL);
if (dbUrl.searchParams.get('sslrootcert') === 'system') {
  dbUrl.searchParams.delete('sslrootcert');
  process.env.DATABASE_URL = dbUrl.toString();
}

function run(cmd, cmdArgs) {
  console.log(`\n> ${cmd} ${cmdArgs.join(' ')}`);
  const res = spawnSync(cmd, cmdArgs, {
    stdio: 'inherit',
    shell: process.platform === 'win32',
    env: process.env,
  });
  if (res.status !== 0) {
    process.exit(res.status ?? 1);
  }
}

async function confirm(question) {
  if (!input.isTTY) {
    console.error('Non-interactive shell: pass --yes with --apply to confirm.');
    process.exit(1);
  }
  const rl = createInterface({ input, output });
  try {
    const answer = (await rl.question(`${question} [y/N] `)).trim().toLowerCase();
    return answer === 'y' || answer === 'yes';
  } finally {
    rl.close();
  }
}

if (!skipChecks) {
  run('pnpm', ['format']);
  run('pnpm', ['cf:api:typecheck']);
  run('pnpm', ['web:typecheck']);
}

if (!skipExport) {
  run('pnpm', [
    'exec',
    'wrangler',
    'd1',
    'export',
    'haven-space',
    '--remote',
    `--output=${dumpPath}`,
  ]);
} else if (!existsSync(dumpPath)) {
  console.error(`Error: --skip-export set but ${dumpPath} does not exist.`);
  process.exit(1);
}

run('pnpm', ['--filter', '@haven-space/api', 'db:migrate']);
run('pnpm', [
  '--filter',
  '@haven-space/api',
  'db:migrate:from-d1',
  '--',
  '--input',
  dumpPath,
  '--dry-run',
]);

if (!apply) {
  console.log(
    `\nDry-run complete. D1 dump kept at ${dumpPath}.\n` +
      `To truncate target Postgres, import data, and deploy Worker, run:\n` +
      `  pnpm cf:api:cutover -- --apply --skip-export --skip-checks --input ${dumpPath}`
  );
  process.exit(0);
}

if (!yes) {
  const ok = await confirm('Proceed with --truncate import and production Worker deploy?');
  if (!ok) {
    console.log('Aborted before --truncate and deploy.');
    process.exit(0);
  }
}

run('pnpm', [
  '--filter',
  '@haven-space/api',
  'db:migrate:from-d1',
  '--',
  '--input',
  dumpPath,
  '--truncate',
]);
run('pnpm', ['cf:api:deploy']);
