import type { ApiErrorBody } from '@bjj/shared';

/** An API error, carrying the stable code the server sends (translated as errors.<code>). */
export class ApiRequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
  }
}

export async function api<T>(
  path: string,
  init: { method?: string; body?: unknown } = {},
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method: init.method ?? 'GET',
      credentials: 'same-origin',
      // FormData (receipt upload) sets its own multipart boundary header.
      headers:
        init.body === undefined || init.body instanceof FormData
          ? {}
          : { 'content-type': 'application/json' },
      body:
        init.body === undefined
          ? undefined
          : init.body instanceof FormData
            ? init.body
            : JSON.stringify(init.body),
    });
  } catch {
    throw new ApiRequestError(0, 'network');
  }
  if (res.status === 204) return undefined as T;
  const data: unknown = await res.json().catch(() => undefined);
  if (!res.ok) {
    const code = (data as ApiErrorBody | undefined)?.error?.code ?? 'generic';
    throw new ApiRequestError(res.status, code);
  }
  return data as T;
}

/** i18n key for any thrown error. */
export function errorKey(error: unknown): string {
  return error instanceof ApiRequestError ? `errors.${error.code}` : 'errors.generic';
}
