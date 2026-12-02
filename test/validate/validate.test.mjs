import assert from 'node:assert/strict';
import test from 'node:test';
import { FORMATS } from '../../src/validate/formats.mjs';
import { assertSafeSchema } from '../../src/validate/schema-safety.mjs';
import { createValidator } from '../../src/validate/validator.mjs';

test('each own format accepts and refuses samples', () => {
  assert.equal(FORMATS.date('2024-02-29'), true);
  assert.equal(FORMATS.date('2023-02-29'), false);
  assert.equal(FORMATS.date('2024-13-01'), false);
  assert.equal(FORMATS['date-time']('2024-01-01T12:00:00Z'), true);
  assert.equal(FORMATS['date-time']('2024-01-01T25:00:00Z'), false);
  assert.equal(FORMATS.uuid('550e8400-e29b-41d4-a716-446655440000'), true);
  assert.equal(FORMATS.uuid('not-a-uuid'), false);
  assert.equal(FORMATS.email('a@b.co'), true);
  assert.equal(FORMATS.email('a..b@c.co'), false);
  assert.equal(FORMATS.uri('https://example.com/x'), true);
  assert.equal(FORMATS.uri('notauri'), false);
  assert.equal(FORMATS.ipv4('1.2.3.4'), true);
  assert.equal(FORMATS.ipv4('999.1.1.1'), false);
  assert.equal(FORMATS.ipv6('::1'), true);
  assert.equal(FORMATS.ipv6('::1%eth0'), false);
});

test('strict mode throws on an unknown keyword; OpenAPI keywords and coercion work', () => {
  const validator = createValidator();
  assert.throws(
    () => validator.compile({ type: 'object', additionalProperties: false, notAKeyword: true }),
    /strict|unknown|notAKeyword/i,
  );
  const withFormat = validator.compile(
    {
      type: 'object',
      additionalProperties: false,
      properties: { when: { type: 'string', format: 'date' } },
      required: ['when'],
    },
    { where: 'body' },
  );
  assert.equal(withFormat({ when: '2024-01-01' }).ok, true);
  assert.equal(withFormat({ when: 'nope' }).ok, false);
  const nullable = validator.compile(
    {
      type: 'object',
      additionalProperties: false,
      properties: { n: { type: 'integer', nullable: true } },
    },
    { where: 'body' },
  );
  assert.equal(nullable({ n: null }).ok, true);
  const coerce = validator.compile(
    {
      type: 'object',
      additionalProperties: false,
      properties: { n: { type: 'integer' } },
      required: ['n'],
    },
    { coerce: true, where: 'query' },
  );
  const input = { n: '7' };
  const out = coerce(input);
  assert.equal(out.ok, true);
  assert.equal(out.value.n, 7);
  assert.equal(input.n, '7');
});

test('assertSafeSchema refuses $data, $id, unsafe patterns and remote refs', () => {
  assert.throws(() => assertSafeSchema({ $data: '/a' }), /\$data/);
  assert.throws(() => assertSafeSchema({ $id: 'x' }), /\$id/);
  assert.throws(() => assertSafeSchema({ type: 'string', pattern: 'a+' }), /maxLength|pattern/);
  assert.throws(
    () => assertSafeSchema({ type: 'string', pattern: '(a+)+', maxLength: 10 }),
    /nested|quantifier|pattern/i,
  );
  assert.throws(() => assertSafeSchema({ $ref: 'https://example.com/schema.json' }), /\$ref|remote/i);
  assert.doesNotThrow(() =>
    assertSafeSchema({
      type: 'object',
      additionalProperties: false,
      properties: { a: { type: 'string', maxLength: 8, pattern: '^[a-z]+$' } },
    }),
  );
});
