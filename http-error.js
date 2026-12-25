export class HttpError extends Error {
  constructor(status, message, code = 'request_error') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** Stops the request with this status and message. */
export function fail(status, message, code = 'request_error') {
  throw new HttpError(status, message, code);
}

/** Stops the request when the condition holds. */
export function failIf(condition, status, message, code = 'request_error') {
  if (condition) fail(status, message, code);
}
