import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import test from 'node:test';

const EXPECTED = '0cc169e3b9e66d4477cc65976d05a86e94a93aa474411590e8bf6a2dc7375bf8';

test('crash outcomes file is unchanged', () => {
  const body = fs.readFileSync(new URL('./expected-outcomes.md', import.meta.url));
  assert.equal(createHash('sha256').update(body).digest('hex'), EXPECTED);
});
