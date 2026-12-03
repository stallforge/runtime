// Host conformance on SQLite and PostgreSQL kernels: same case ids and outcomes.
// Full parity is one timed test per group so a failure or delay names the group immediately.
import assert from 'node:assert/strict';
import test from 'node:test';
import { CONFORMANCE_GROUPS, runHostConformance } from '#sdk/conformance';
import { createKernelAdapter } from './conformance/kernel-adapter.mjs';
import { createPgKernelAdapter } from './conformance/pg-kernel-adapter.mjs';
import { pgEnv } from './support/pg-env.mjs';

const key = (item) => `${item.group}/${item.id}`;
const failures = (report) =>
  report.results.filter((item) => item.status === 'fail').map((item) => `${key(item)}: ${item.message}`);

function logTiming(label, ms, extra = '') {
  const line = `conformance-timing ${label} ${ms}ms${extra ? ` ${extra}` : ''}`;
  console.log(line);
}

function assertGroupParity(group, sqlite, postgres) {
  assert.deepEqual(failures(sqlite), [], `sqlite failed in group ${group}`);
  assert.deepEqual(failures(postgres), [], `postgres failed in group ${group}`);
  assert.deepEqual(
    postgres.results.map(key),
    sqlite.results.map(key),
    `the hosts ran different cases in group ${group}`,
  );
  assert.deepEqual(
    postgres.results.map((item) => item.status),
    sqlite.results.map((item) => item.status),
    `the hosts disagreed on outcomes in group ${group}`,
  );
  assert.ok(postgres.results.length > 0, `no case ran for the group ${group}`);
  assert.ok(
    postgres.results.every((item) => item.group === group),
    `results escaped the requested group ${group}`,
  );
  const skipped = postgres.results
    .filter((item) => item.status === 'skipped')
    .map((item) => `${key(item)}: ${item.message}`);
  for (const item of postgres.results) {
    if (item.status === 'skipped')
      assert.ok(item.message.trim().length >= 5, `${key(item)} was skipped without a reason`);
  }
  assert.deepEqual(skipped, [], `group ${group} skipped cases`);
}

test('pgEnv reports not run with variable names only when unset', () => {
  const previous = {
    PG_PLUGIN_BUNDLE: process.env.PG_PLUGIN_BUNDLE,
    PG_TEST_URL: process.env.PG_TEST_URL,
    PG_REQUIRED: process.env.PG_REQUIRED,
  };
  try {
    delete process.env.PG_PLUGIN_BUNDLE;
    delete process.env.PG_TEST_URL;
    delete process.env.PG_REQUIRED;
    const missing = pgEnv();
    assert.equal(missing.ok, false);
    assert.match(missing.reason, /PG_PLUGIN_BUNDLE/);
    assert.match(missing.reason, /PG_TEST_URL/);
    assert.doesNotMatch(missing.reason, /postgres:\/\//);
    process.env.PG_REQUIRED = '1';
    assert.throws(
      () => pgEnv({ required: true }),
      (error) => error.code === 'pg_required',
    );
  } finally {
    for (const [name, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
});

test('tracer: one conformance group runs end to end on the PostgreSQL kernel', { timeout: 600000 }, async (t) => {
  const env = pgEnv();
  if (!env.ok) {
    t.skip(env.reason);
    return;
  }
  const started = Date.now();
  const adapter = createPgKernelAdapter();
  const report = await runHostConformance(adapter, { only: ['load-and-refuse'] });
  logTiming('tracer/load-and-refuse', Date.now() - started, `cases=${report.results.length}`);
  assert.deepEqual(failures(report), []);
  assert.equal(report.ok, true);
  assert.ok(report.results.length > 0);
  assert.ok(report.results.every((item) => item.group === 'load-and-refuse'));
});

for (const group of CONFORMANCE_GROUPS) {
  test(
    `parity: ${group} matches on sqlite and postgres`,
    { timeout: 1_200_000 },
    async (t) => {
      const env = pgEnv();
      if (!env.ok) {
        t.skip(env.reason);
        return;
      }
      const started = Date.now();
      const sqliteStarted = Date.now();
      const sqlite = await runHostConformance(createKernelAdapter(), { only: [group] });
      const sqliteMs = Date.now() - sqliteStarted;
      const postgresStarted = Date.now();
      const postgres = await runHostConformance(createPgKernelAdapter(), { only: [group] });
      const postgresMs = Date.now() - postgresStarted;
      const totalMs = Date.now() - started;
      const caseLines = postgres.results
        .map((item) => `${item.id}:${item.status}:${item.ms ?? '?'}ms`)
        .join(',');
      logTiming(`parity/${group}`, totalMs, `sqlite=${sqliteMs}ms postgres=${postgresMs}ms cases=${caseLines}`);
      assertGroupParity(group, sqlite, postgres);
    },
  );
}

test('negative control: a postgres adapter that hides audit rows fails the capability group', {
  timeout: 600000,
}, async (t) => {
  const env = pgEnv();
  if (!env.ok) {
    t.skip(env.reason);
    return;
  }
  const started = Date.now();
  const base = createPgKernelAdapter();
  const broken = {
    name: 'kernel-postgres-without-audit',
    create: async (options) => ({ ...(await base.create(options)), audit: () => [] }),
  };
  const report = await runHostConformance(broken, { only: ['capabilities'] });
  logTiming('negative-control/capabilities', Date.now() - started);
  assert.equal(report.ok, false);
  assert.ok(report.results.some((item) => item.status === 'fail' && item.id.includes('denied-and-audited')));
});
