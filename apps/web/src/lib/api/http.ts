import type { ApiErrorBody } from "@groupss/shared/api-types";
import { reviveDates } from "@groupss/shared/json";

/** Where the browser reaches the API. */
export const PUBLIC_API_URL =
  process.env.NEXT_PUBLIC_BACKEND_URL ?? "http://localhost:4000";

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/** Sends one request to the API; each environment supplies its own. */
export type Transport = (path: string, init: RequestInit) => Promise<Response>;

type Query = Record<string, string | number | null | undefined>;

export type SendOptions = {
  /** Let the request finish after the page is gone (closed tab, reload). */
  keepalive?: boolean;
};

export type Requester = {
  get<T>(path: string, query?: Query): Promise<T>;
  send<T>(
    method: string,
    path: string,
    body?: FormData | object,
    options?: SendOptions,
  ): Promise<T>;
};

function withQuery(path: string, query?: Query): string {
  if (!query) return path;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null && value !== "") {
      params.set(key, String(value));
    }
  }
  const qs = params.toString();
  return qs ? `${path}?${qs}` : path;
}

async function parse<T>(response: Response): Promise<T> {
  if (response.status === 204) return undefined as T;

  const text = await response.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text, reviveDates);
    } catch {
      data = null;
    }
  }

  if (!response.ok) {
    const message =
      (data as ApiErrorBody | null)?.error ??
      `Request failed with status ${response.status}`;
    throw new ApiError(message, response.status);
  }

  return data as T;
}

export function createRequester(transport: Transport): Requester {
  return {
    async get<T>(path: string, query?: Query) {
      return parse<T>(await transport(withQuery(path, query), { method: "GET" }));
    },

    async send<T>(
      method: string,
      path: string,
      body?: FormData | object,
      options?: SendOptions,
    ) {
      const init: RequestInit = { method };
      if (options?.keepalive) init.keepalive = true;
      if (body instanceof FormData) {
        // The browser sets the multipart boundary itself.
        init.body = body;
      } else if (body !== undefined) {
        init.body = JSON.stringify(body);
        init.headers = { "Content-Type": "application/json" };
      }
      return parse<T>(await transport(path, init));
    },
  };
}

/** Resolves to null instead of throwing when the API answers 404. */
export async function orNull<T>(request: Promise<T>): Promise<T | null> {
  try {
    return await request;
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}
