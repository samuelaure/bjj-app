import { HttpException, HttpStatus } from '@nestjs/common';
import type { ApiErrorBody } from '@bjj/shared';

/**
 * Every API error carries a stable `code` instead of a message: the client translates it
 * (errors.<code>), so no user-facing Spanish lives in the API.
 */
export class ApiError extends HttpException {
  constructor(status: HttpStatus, code: string, issues?: unknown) {
    const body: ApiErrorBody = { error: issues === undefined ? { code } : { code, issues } };
    super(body, status);
  }
}

export const unauthorized = (code = 'auth.unauthenticated') =>
  new ApiError(HttpStatus.UNAUTHORIZED, code);
export const forbidden = (code = 'auth.forbidden') => new ApiError(HttpStatus.FORBIDDEN, code);
// 404, not 403, for resources outside the caller's gym: a 403 would confirm the id exists.
export const notFound = (code = 'not_found') => new ApiError(HttpStatus.NOT_FOUND, code);
export const conflict = (code: string) => new ApiError(HttpStatus.CONFLICT, code);
