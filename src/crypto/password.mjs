// Password hashing: Argon2id by default, scrypt kept for verifying imported hashes and for runtimes without argon2.
// Hashes are PHC strings. Stored-hash parameters are bounded so a hostile import cannot ask for gigabytes.
import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { createLimiter } from './limiter.mjs';

export const PASSWORD_POLICY = Object.freeze({
  minLength: 12,
  maxLength: 128,
  verifyMaxLength: 1024,
  maxParallel: 4,
  argon2: Object.freeze({ memoryKiB: 19456, passes: 2, parallelism: 1, saltBytes: 16, tagBytes: 32 }),
  scrypt: Object.freeze({ logN: 17, r: 8, p: 1, saltBytes: 16, tagBytes: 32 }),
});
const BOUNDS = { memoryKiB: 262144, passes: 10, parallelism: 8, logN: 20, r: 16, p: 4 };
const DUMMY_SALT = Buffer.alloc(16, 1);
/**
 * @param {'argon2id' | 'scrypt'} algorithm
 * @returns {Argon2Policy | ScryptPolicy}
 */
const policyOf = (algorithm) => (algorithm === 'argon2id' ? PASSWORD_POLICY.argon2 : PASSWORD_POLICY.scrypt);

export const counters = { derivations: 0 };
/**
 * @typedef {{ memoryKiB: number, passes: number, parallelism: number, saltBytes: number, tagBytes: number }} Argon2Policy
 * @typedef {{ logN: number, r: number, p: number, saltBytes: number, tagBytes: number }} ScryptPolicy
 * @typedef {{ algorithm: 'argon2id', memoryKiB: number, passes: number, parallelism: number, salt: Buffer, tag: Buffer }} ParsedArgon2
 * @typedef {{ algorithm: 'scrypt', logN: number, r: number, p: number, salt: Buffer, tag: Buffer }} ParsedScrypt
 * @typedef {ParsedArgon2 | ParsedScrypt} ParsedHash
 */
/** @type {((algorithm: string, parameters: Record<string, unknown>) => Promise<Buffer>) | null} */
const argon2 =
  typeof crypto.argon2 === 'function'
    ? /** @type {(algorithm: string, parameters: Record<string, unknown>) => Promise<Buffer>} */ (
        /** @type {unknown} */ (promisify(crypto.argon2))
      )
    : null;
/** @type {(password: import('node:crypto').BinaryLike, salt: import('node:crypto').BinaryLike, keylen: number, options: import('node:crypto').ScryptOptions) => Promise<Buffer>} */
const scrypt =
  /** @type {(password: import('node:crypto').BinaryLike, salt: import('node:crypto').BinaryLike, keylen: number, options: import('node:crypto').ScryptOptions) => Promise<Buffer>} */ (
    /** @type {unknown} */ (promisify(crypto.scrypt))
  );
const limit = createLimiter(PASSWORD_POLICY.maxParallel);
export const argon2Available = () => argon2 !== null;

export class PasswordPolicyError extends Error {
  constructor(message) {
    super(message);
    this.name = 'PasswordPolicyError';
    this.code = 'password_policy';
  }
}

/**
 * Length is counted in code points after NFKC.
 * @param {unknown} password
 * @param {{ min?: number, max?: number }} [limits]
 */
export function normalizePassword(password, { min = PASSWORD_POLICY.minLength, max = PASSWORD_POLICY.maxLength } = {}) {
  if (typeof password !== 'string') throw new PasswordPolicyError('the password must be text');
  const text = password.normalize('NFKC');
  const length = Array.from(text).length;
  if (length < min || length > max) throw new PasswordPolicyError(`the password must have ${min} to ${max} characters`);
  return text;
}

const b64 = (buffer) => Buffer.from(buffer).toString('base64').replace(/=+$/, '');
const unb64 = (text) => Buffer.from(text, 'base64');

/**
 * @param {{
 *   message: Buffer,
 *   nonce: Buffer,
 *   memoryKiB: number,
 *   passes: number,
 *   parallelism: number,
 *   tagBytes: number,
 *   secret?: Buffer,
 *   associatedData?: Buffer,
 * }} input
 */
export async function deriveArgon2id({
  message,
  nonce,
  memoryKiB,
  passes,
  parallelism,
  tagBytes,
  secret,
  associatedData,
}) {
  if (argon2 === null) throw new Error('crypto.argon2 is not available on this runtime');
  counters.derivations += 1;
  const parameters = { message, nonce, memory: memoryKiB, passes, parallelism, tagLength: tagBytes };
  if (secret) parameters.secret = secret;
  if (associatedData) parameters.associatedData = associatedData;
  return Buffer.from(await argon2('argon2id', parameters));
}

/**
 * @param {{ message: Buffer, salt: Buffer, logN: number, r: number, p: number, tagBytes: number }} input
 */
export async function deriveScrypt({ message, salt, logN, r, p, tagBytes }) {
  counters.derivations += 1;
  return Buffer.from(await scrypt(message, salt, tagBytes, { N: 2 ** logN, r, p, maxmem: 256 * 1024 * 1024 }));
}

/**
 * @param {'argon2id' | 'scrypt'} algorithm
 * @param {Argon2Policy | ScryptPolicy | (ParsedHash & { tagBytes?: number })} params
 * @param {Buffer} message
 * @param {Buffer} nonce
 */
const derive = (algorithm, params, message, nonce) => {
  if (algorithm === 'argon2id') {
    const argonParams =
      /** @type {Argon2Policy & { tagBytes?: number, memoryKiB: number, passes: number, parallelism: number }} */ (
        params
      );
    return deriveArgon2id({
      message,
      nonce,
      memoryKiB: argonParams.memoryKiB,
      passes: argonParams.passes,
      parallelism: argonParams.parallelism,
      tagBytes: argonParams.tagBytes ?? PASSWORD_POLICY.argon2.tagBytes,
    });
  }
  const scryptParams = /** @type {ScryptPolicy & { tagBytes?: number }} */ (params);
  return deriveScrypt({
    message,
    salt: nonce,
    logN: scryptParams.logN,
    r: scryptParams.r,
    p: scryptParams.p,
    tagBytes: scryptParams.tagBytes ?? PASSWORD_POLICY.scrypt.tagBytes,
  });
};

/**
 * @param {string} password
 * @param {{ algorithm?: 'argon2id' | 'scrypt', salt?: Buffer }} [options]
 */
export async function hashPassword(password, { algorithm = argon2 ? 'argon2id' : 'scrypt', salt } = {}) {
  if (algorithm !== 'argon2id' && algorithm !== 'scrypt')
    throw new RangeError(`unknown password algorithm "${algorithm}"`);
  const message = Buffer.from(normalizePassword(password), 'utf8');
  const nonce = salt ?? crypto.randomBytes(policyOf(algorithm).saltBytes);
  const tag = await limit(() => derive(algorithm, policyOf(algorithm), message, nonce));
  const tail = `${b64(nonce)}$${b64(tag)}`;
  if (algorithm === 'argon2id') {
    const policy = PASSWORD_POLICY.argon2;
    return `$argon2id$v=19$m=${policy.memoryKiB},t=${policy.passes},p=${policy.parallelism}$${tail}`;
  }
  const policy = PASSWORD_POLICY.scrypt;
  return `$scrypt$ln=${policy.logN},r=${policy.r},p=${policy.p}$${tail}`;
}

/**
 * Returns the parsed hash, or null when the text is not a hash this module accepts (including out-of-bounds parameters).
 * @param {unknown} stored
 * @returns {ParsedHash | null}
 */
export function parseHash(stored) {
  if (typeof stored !== 'string' || stored.length > 512) return null;
  const argon = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/.exec(stored);
  if (argon) {
    const [memoryKiB, passes, parallelism] = argon.slice(1, 4).map(Number);
    const salt = unb64(argon[4]);
    const tag = unb64(argon[5]);
    const ok =
      parallelism >= 1 &&
      parallelism <= BOUNDS.parallelism &&
      passes >= 1 &&
      passes <= BOUNDS.passes &&
      memoryKiB >= 8 * parallelism &&
      memoryKiB <= BOUNDS.memoryKiB &&
      salt.length >= 8 &&
      tag.length >= 16 &&
      tag.length <= 64;
    return ok ? { algorithm: 'argon2id', memoryKiB, passes, parallelism, salt, tag } : null;
  }
  const scry = /^\$scrypt\$ln=(\d+),r=(\d+),p=(\d+)\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/.exec(stored);
  if (scry) {
    const [logN, r, p] = scry.slice(1, 4).map(Number);
    const salt = unb64(scry[4]);
    const tag = unb64(scry[5]);
    const ok =
      logN >= 1 &&
      logN <= BOUNDS.logN &&
      r >= 1 &&
      r <= BOUNDS.r &&
      p >= 1 &&
      p <= BOUNDS.p &&
      salt.length >= 8 &&
      tag.length >= 16 &&
      tag.length <= 64;
    return ok ? { algorithm: 'scrypt', logN, r, p, salt, tag } : null;
  }
  return null;
}

// True when a successful sign-in should store a fresh hash.
/** @param {unknown} stored */
export function needsRehash(stored) {
  const parsed = parseHash(stored);
  if (parsed === null) return false;
  if (parsed.algorithm === 'scrypt') {
    return argon2 !== null || parsed.logN < PASSWORD_POLICY.scrypt.logN;
  }
  const want = PASSWORD_POLICY.argon2;
  return parsed.memoryKiB < want.memoryKiB || parsed.passes < want.passes || parsed.tag.length < want.tagBytes;
}

// Returns { ok, needsRehash }. A missing or unreadable hash and an over-long password still cost one derivation, so
// response time does not reveal whether an identity exists.
/**
 * @param {unknown} password
 * @param {unknown} stored
 * @returns {Promise<{ ok: boolean, needsRehash: boolean }>}
 */
export async function verifyPassword(password, stored) {
  /** @type {string | null} */
  let text = null;
  try {
    text = normalizePassword(password, { min: 1, max: PASSWORD_POLICY.verifyMaxLength });
  } catch {
    text = null;
  }
  const parsed = text === null ? null : parseHash(stored);
  if (parsed === null || text === null) {
    const algorithm = argon2 !== null ? 'argon2id' : 'scrypt';
    await limit(() =>
      derive(algorithm, policyOf(algorithm), Buffer.from('dummy password for equal cost', 'utf8'), DUMMY_SALT),
    );
    return { ok: false, needsRehash: false };
  }
  const message = Buffer.from(text, 'utf8');
  const derived = await limit(() =>
    derive(parsed.algorithm, { ...parsed, tagBytes: parsed.tag.length }, message, parsed.salt),
  );
  const ok = derived.length === parsed.tag.length && crypto.timingSafeEqual(derived, parsed.tag);
  return { ok, needsRehash: ok && needsRehash(stored) };
}
