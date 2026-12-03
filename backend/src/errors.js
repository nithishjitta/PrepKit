/** Structured error used across layers; `code` is stable and machine-readable. */
export class AppError extends Error {
  constructor(code, message, { status = 400, details, cause } = {}) {
    super(message, cause ? { cause } : undefined);
    this.name = 'AppError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}
export const toErrorBody = (err) => ({
  error: { code: err.code || 'INTERNAL', message: err.message || 'Unexpected error', details: err.details },
});
