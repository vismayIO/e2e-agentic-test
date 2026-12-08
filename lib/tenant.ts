import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { env } from './env.ts';

/**
 * The two kinds of tenant the console serves (docs/testing.md → "Tenants"), each a deployment of its own with its
 * own admin:
 *   msp    — a managed service provider: its own organization and the client organizations it serves
 *   direct — a direct customer: one organization, no clients
 *
 * One run tests one tenant: `APP_TENANT` (default `msp`). The nightly runs every tenant, one after the other.
 * What belongs to a tenant is read from `<NAME>_<TENANT>`: APP_URL_MSP, APP_ADMIN_EMAIL_DIRECT, …
 *
 * A test file that only one tenant has is named for it: `<name>.msp.e2e.ts`, `<name>.direct.e2e.ts`. A run does
 * not discover the other tenant's files at all (`testGlobs`, the config's `tests`), so they are neither run nor
 * reported as skipped there. A file without a tenant in its name runs on every tenant.
 */
export const TENANTS = ['msp', 'direct'] as const;
export type Tenant = (typeof TENANTS)[number];

export const isTenant = (name: string): name is Tenant => (TENANTS as readonly string[]).includes(name);

/** The tenant this run tests. A wrong value is an error, never a silent fallback to another tenant. */
export function tenant(): Tenant {
  const name = env('APP_TENANT') ?? 'msp';
  if (!isTenant(name)) throw new Error(`APP_TENANT is "${name}"; it must be one of: ${TENANTS.join(', ')}`);
  return name;
}

/** The name of a tenant's own variable: `APP_URL` → `APP_URL_MSP`. */
export const tenantVar = (name: string, of: Tenant = tenant()): string => `${name}_${of.toUpperCase()}`;

/** The value of a tenant's own variable, such as `tenantEnv('APP_URL')` → APP_URL_MSP on the msp tenant. */
export const tenantEnv = (name: string, of: Tenant = tenant()): string | undefined => env(tenantVar(name, of));

/** The tenant a test file is for, by its name (`clients.msp.e2e.ts` → msp); undefined for a file of every tenant. */
export const tenantOfFile = (file: string): Tenant | undefined => TENANTS.find((t) => file.endsWith(`.${t}.e2e.ts`));

/** The config's `tests` for a run on `of`: every test file but the other tenants' (e2e docs: reference/config → tests). */
export const testGlobs = (of: Tenant = tenant()): string[] =>
  ['tests/**/*.e2e.ts', ...TENANTS.filter((t) => t !== of).map((t) => `!tests/**/*.${t}.e2e.ts`)];

// Self-check: node lib/tenant.ts
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  assert.equal(tenantVar('APP_URL', 'msp'), 'APP_URL_MSP');
  assert.equal(tenantVar('APP_ADMIN_EMAIL', 'direct'), 'APP_ADMIN_EMAIL_DIRECT');
  assert.equal(isTenant('direct'), true);
  assert.equal(isTenant('client'), false);
  const saved = process.env.APP_TENANT;
  process.env.APP_TENANT = 'nope';
  assert.throws(() => tenant(), /must be one of: msp, direct/);
  process.env.APP_TENANT = 'direct';
  assert.equal(tenant(), 'direct');
  delete process.env.APP_TENANT;
  assert.equal(tenant(), 'msp');
  assert.equal(tenantOfFile('tests/organisation/clients.msp.e2e.ts'), 'msp');
  assert.equal(tenantOfFile('tests/iam/my-org.direct.e2e.ts'), 'direct');
  assert.equal(tenantOfFile('tests/iam/roles.e2e.ts'), undefined);
  assert.equal(tenantOfFile('tests/iam/msp.e2e.ts'), undefined); // a file named after a tenant is not that tenant's
  assert.deepEqual(testGlobs('msp'), ['tests/**/*.e2e.ts', '!tests/**/*.direct.e2e.ts']);
  assert.deepEqual(testGlobs('direct'), ['tests/**/*.e2e.ts', '!tests/**/*.msp.e2e.ts']);
  if (saved !== undefined) process.env.APP_TENANT = saved;
  console.log('tenant ok');
}
