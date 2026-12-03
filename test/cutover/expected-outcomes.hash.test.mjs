import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import test from 'node:test';

const EXPECTED = '';

test('crash outcomes file is unchanged', () => {
  const body = fs.readFileSync(new URL('./expected-outcomes.md', import.meta.url));
  assert.equal(createHash('sha256').update(body).digest('hex'), EXPECTED);
});
