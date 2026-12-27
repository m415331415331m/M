import fs from 'node:fs/promises';
import path from 'node:path';
import type { VerifiedStoreCatalogPayload } from '../src/core/catalogIntegrity.ts';

function getArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx === -1 || idx + 1 >= process.argv.length) return undefined;
  return process.argv[idx + 1];
}

function hasFlag(flag: string): boolean {
  return process.argv.includes(flag);
}

async function resolveAdminToken(baseUrl: string): Promise<string> {
  const cliToken = getArg('--token') || process.env.WESAL_ADMIN_TOKEN;
  if (cliToken) return cliToken.trim();

  const email = getArg('--admin-email') || process.env.WESAL_ADMIN_EMAIL;
  const password = getArg('--admin-password') || process.env.WESAL_ADMIN_PASSWORD;
  if (!email || !password) {
    throw new Error(
      'Missing admin credentials. Provide --token / WESAL_ADMIN_TOKEN or --admin-email + --admin-password (or WESAL_ADMIN_EMAIL / WESAL_ADMIN_PASSWORD).',
    );
  }

  const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, expectedPortal: 'DESKTOP' }),
  });
  const loginData = (await loginRes.json().catch(() => ({}))) as { token?: string; error?: string };
  if (!loginRes.ok || !loginData.token) {
    throw new Error(`Admin login failed (${loginRes.status}): ${loginData.error || 'unknown error'}`);
  }
  return loginData.token;
}

async function main() {
  const targetUrl = (getArg('--target-url') || 'https://mawasil-ultimate-enterprise-ecosystem.ai.studio').replace(/\/+$/, '');
  const storeId = Number(getArg('--store-id') || '');
  const execute = hasFlag('--execute');
  const mode =
    getArg('--mode') === 'ARCHIVE_OR_DELETE_EMPTY_AND_ACTIVATE'
      ? 'ARCHIVE_OR_DELETE_EMPTY_AND_ACTIVATE'
      : 'FILL_TARGET_IN_PLACE';
  const catalogJsonPath = getArg('--catalog-json');

  if (!Number.isInteger(storeId) || storeId <= 0) {
    throw new Error('Provide a valid --store-id <id>');
  }
  if (!catalogJsonPath) {
    throw new Error('Provide --catalog-json <path-to-verified-store-catalog.json>. No hardcoded menus are bundled.');
  }

  const catalog = JSON.parse(await fs.readFile(path.resolve(catalogJsonPath), 'utf8')) as VerifiedStoreCatalogPayload;

  const token = await resolveAdminToken(targetUrl);
  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };

  console.log(`[WESAL Catalog Migration] Target=${targetUrl} StoreId=${storeId} Mode=${mode} Execute=${execute}`);

  const inspectRes = await fetch(`${targetUrl}/api/admin/stores/${storeId}/integrity`, { headers });
  const inspectData = await inspectRes.json().catch(() => ({}));
  if (!inspectRes.ok) {
    throw new Error(
      `GET /api/admin/stores/${storeId}/integrity failed (${inspectRes.status}): ${JSON.stringify(inspectData)}`,
    );
  }
  console.log('Current store inspection:', JSON.stringify(inspectData, null, 2));

  if (!execute) {
    console.log('\n[DRY RUN] No changes applied. Re-run with --execute to apply the verified catalog replacement.');
    console.log(`Catalog ready: store="${catalog.store.nameAr}", categories=${catalog.categories.length}, products=${catalog.products.length}`);
    return;
  }

  const replaceRes = await fetch(`${targetUrl}/api/admin/stores/${storeId}/replace-with-catalog`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ mode, catalog }),
  });
  const replaceData = await replaceRes.json().catch(() => ({}));
  if (!replaceRes.ok) {
    throw new Error(
      `POST /api/admin/stores/${storeId}/replace-with-catalog failed (${replaceRes.status}): ${JSON.stringify(replaceData)}`,
    );
  }
  console.log('\n[EXECUTED] Replacement outcome:', JSON.stringify(replaceData, null, 2));
}

main().catch((err) => {
  console.error('[WESAL Catalog Migration Error]', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
