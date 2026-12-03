import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import test from 'node:test';

const EXPECTED = 'd1a3e910d671c8213cd9c07df2c439c5f7ae0593db36f71c1961954d714826b4';

test('crash outcomes file is unchanged', () => {
  const body = fs.readFileSync(new URL('./expected-outcomes.md', import.meta.url));
  assert.equal(createHash('sha256').update(body).digest('hex'), EXPECTED);
});
