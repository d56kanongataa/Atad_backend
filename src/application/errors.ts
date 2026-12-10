/** Application error with a stable code; the HTTP layer maps `httpStatus`. */
export class AppError extends Error {
  constructor(readonly code: string, message: string, readonly httpStatus = 400) { super(message); }
}
export const notFound = (what: string) => new AppError('NOT_FOUND', `${what} not found`, 404);
export const forbidden = () => new AppError('FORBIDDEN', 'Not allowed', 403);
