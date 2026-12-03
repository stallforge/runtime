import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import test from 'node:test';

const EXPECTED = 'a95646910af7cd6ff02f77ed56066524fcc91de8739c0f4aa6b66dc8a05d4fef';

test('crash outcomes file is unchanged', () => {
  const body = fs.readFileSync(new URL('./expected-outcomes.md', import.meta.url));
  assert.equal(createHash('sha256').update(body).digest('hex'), EXPECTED);
});
