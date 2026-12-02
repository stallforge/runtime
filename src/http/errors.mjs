// Every failure leaves through this module; codes come from the closed list in the contracts package.
import errorCodes from '#contracts/error-codes.json' with { type: 'json' };

export const ERROR_STATUS = Object.freeze(Object.fromEntries(errorCodes.codes.map((e) => [e.code, e.status])));
/** @param {unknown} code */
export const isListedCode = (code) => typeof code === 'string' && Object.hasOwn(ERROR_STATUS, code);

export class HttpError extends Error {
  /**
   * @param {string} code
   * @param {string} message
   * @param {{ details?: unknown, headers?: Record<string, string> }} [options]
   */
  constructor(code, message, { details = null, headers = {} } = {}) {
    if (!isListedCode(code)) throw new TypeError(`error code is not in the closed list: ${String(code)}`);
    super(message);
    this.name = 'HttpError';
    /** @type {string} */
    this.code = code;
    /** @type {number} */
    this.status = ERROR_STATUS[code];
    /** @type {unknown} */
    this.details = details;
    /** @type {Record<string, string>} */
    this.headers = headers;
  }
}

/**
 * A domain Error that already carries a listed code keeps it; anything else becomes a generic internal error.
 * @param {unknown} error
 */
export function toHttpError(error) {
  if (error instanceof HttpError) return error;
  if (error instanceof Error) {
    const candidate = /** @type {Error & { code?: unknown, details?: unknown }} */ (error);
    if (isListedCode(candidate.code) && candidate.code !== 'internal_error') {
      const details = candidate.details !== null && typeof candidate.details === 'object' ? candidate.details : null;
      return new HttpError(/** @type {string} */ (candidate.code), String(candidate.message).slice(0, 2000), {
        details,
      });
    }
  }
  return new HttpError('internal_error', 'The server failed to handle this request.');
}
