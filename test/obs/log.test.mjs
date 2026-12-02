import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import * as one from '../../src/log/index.mjs';
import * as obs from '../../src/obs/log.mjs';

test('obs log re-exports the one process logger and holds no second redactor', () => {
  assert.equal(obs.createLogger, one.createLogger);
  assert.equal(obs.redact, one.redact);
  assert.equal(obs.REDACTED, one.REDACTED);
  assert.equal(obs.revealed, one.reveal);
  assert.equal(typeof obs.silentLogger.info, 'function');
  const source = fs.readFileSync(new URL('../../src/obs/log.mjs', import.meta.url), 'utf8');
  assert.equal(/SENSITIVE_KEY|maxDepth|REDACTED\s*=/.test(source), false);
});
