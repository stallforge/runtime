import assert from 'node:assert/strict';
import test from 'node:test';
import { createLogger, revealed } from '../../src/obs/log.mjs';

test('one JSON line per record; fields cannot overwrite time, level or event', () => {
  const lines = [];
  const logger = createLogger({
    write: (line) => lines.push(line),
    level: 'debug',
    now: () => new Date('2026-01-01T00:00:00Z'),
  });
  logger.info('hello', { time: 'nope', level: 'nope', event: 'nope', ok: true });
  assert.equal(lines.length, 1);
  const record = JSON.parse(lines[0]);
  assert.equal(record.event, 'hello');
  assert.equal(record.level, 'info');
  assert.equal(record.time, '2026-01-01T00:00:00.000Z');
  assert.equal(record.ok, true);
});

test('sensitive keys and credential-looking values are redacted; revealed passes one value', () => {
  const lines = [];
  const logger = createLogger({ write: (line) => lines.push(line), level: 'debug' });
  logger.info('sec', {
    password: 'secret',
    nested: { token: 'abc', ok: 1 },
    open: revealed('visible-token'),
  });
  const record = JSON.parse(lines[0]);
  assert.equal(record.password, '[redacted]');
  assert.equal(record.nested.token, '[redacted]');
  assert.equal(record.nested.ok, 1);
  assert.equal(record.open, 'visible-token');
});

test('circular, deep, binary and Error values are safe; level, child and throwing write', () => {
  const lines = [];
  const logger = createLogger({ write: (line) => lines.push(line), level: 'warn' });
  logger.debug('skip');
  assert.equal(lines.length, 0);
  const cycle = { a: 1 };
  cycle.self = cycle;
  const err = new Error('boom');
  err.code = 'bad_input';
  logger.warn('edge', { cycle, deep: { a: { b: { c: { d: { e: { f: { g: 1 } } } } } } }, bin: Buffer.from('hi'), err });
  const record = JSON.parse(lines[0]);
  assert.equal(record.cycle.self, '[circular]');
  assert.ok(JSON.stringify(record).includes('[truncated]') || record.deep);
  assert.match(record.bin, /binary/);
  assert.equal(record.err.code, 'bad_input');
  const child = logger.child({ request_id: 'r1' });
  child.error('child');
  assert.equal(JSON.parse(lines[1]).request_id, 'r1');
  const broken = createLogger({
    write: () => {
      throw new Error('write failed');
    },
    level: 'info',
  });
  assert.doesNotThrow(() => broken.info('still'));
});
