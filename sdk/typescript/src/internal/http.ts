// Copyright 2026 Oddbit (https://oddbit.id)
// SPDX-License-Identifier: Apache-2.0

import { ShrtnrError } from "../errors";
import type { Link } from "../models";
import { keysToCamel, keysToSnake } from "./case";
import { withLinkDefaults } from "./link";

/**
 * The JSON container a resource method can consume: a single resource
 * (`object`) or a list to map over (`array`). The transport cannot infer it
 * from the response, so each call names it.
 */
export type JsonShape = "object" | "array";

export interface HttpClientConfig {
  baseUrl: string;
  apiKey: string;
  fetch?: typeof fetch;
}

// The API reads this header to record how a link or bundle was created:
// "sdk" when it is present, "api" otherwise (src/api/links.ts,
// src/api/bundles.ts). Sent on every request, including the text ones, so
// the attribution never depends on which method a caller reached for.
const CLIENT_HEADER = "sdk";

// Browsers brand-check fetch's receiver, so the global implementation stays
// bound to globalThis. Environments without one (Node 17 and older, legacy
// browsers) get a ShrtnrError pointing at the `fetch` config option rather than
// a raw TypeError from `.bind`.
function resolveGlobalFetch(): typeof fetch {
  const globalFetch = globalThis.fetch;
  if (typeof globalFetch !== "function") {
    throw new ShrtnrError(
      0,
      "This environment has no global fetch; pass a fetch implementation via the client's `fetch` option",
    );
  }
  return globalFetch.bind(globalThis);
}

// A base URL that does not parse fails on the first request with the
// documented ShrtnrError, not here in the constructor.
function originOf(baseUrl: string): string {
  try {
    return new URL(baseUrl).origin;
  } catch {
    return baseUrl;
  }
}

export class HttpClient {
  private readonly baseUrl: string;
  /** Origin of the base URL, the fallback for a link without `short_origin`. */
  private readonly origin: string;
  private readonly authHeader: string;
  private readonly fetchFn: typeof fetch;

  constructor(config: HttpClientConfig) {
    this.baseUrl = config.baseUrl.replace(/\/+$/, "");
    this.origin = originOf(this.baseUrl);
    this.authHeader = `Bearer ${config.apiKey}`;
    // A caller-supplied fetch needs the same globalThis binding as the
    // default: it's typically a bare reference like `window.fetch` (see the
    // README's custom-fetch example), and Function.prototype.bind on an
    // already-bound function ignores the new receiver, so this is a no-op
    // for implementations that don't care about `this`.
    this.fetchFn = config.fetch ? config.fetch.bind(globalThis) : resolveGlobalFetch();
  }

  /**
   * request() for an endpoint that answers a link or a list of links. Every
   * such call goes through here so none can forget the defaults for a
   * deployment older than a field: `shortOrigin` and `disabledAt`
   * (withLinkDefaults).
   */
  requestLink<T extends Link | Link[]>(
    method: string,
    path: string,
    options: { body?: unknown; query?: Record<string, string | undefined>; shape?: JsonShape } = {},
  ): Promise<T> {
    return this.request<T>(method, path, options).then((value) => withLinkDefaults(value, this.origin));
  }

  async request<T>(
    method: string,
    path: string,
    options: { body?: unknown; query?: Record<string, string | undefined>; shape?: JsonShape } = {},
  ): Promise<T> {
    const shape: JsonShape = options.shape ?? "object";
    const url = this.buildUrl(path, options.query);
    const headers: Record<string, string> = {
      Authorization: this.authHeader,
      "X-Client": CLIENT_HEADER,
    };

    const init: RequestInit = { method, headers };

    if (options.body !== undefined) {
      headers["Content-Type"] = "application/json";
      init.body = JSON.stringify(keysToSnake(options.body));
    }

    let res: Response;
    try {
      res = await this.fetchFn(url, init);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new ShrtnrError(0, msg);
    }

    if (!res.ok) {
      // Read and parse in separate steps, same as the success path below: a
      // connection reset while streaming an error body is a transport
      // failure (status 0), not the server's declared HTTP status.
      const text = await this.readBody(res);
      let serverMessage = `HTTP ${res.status}`;
      try {
        const json = JSON.parse(text) as { error?: string };
        if (typeof json.error === "string") serverMessage = json.error;
      } catch {
        // ignore parse failure; keep default message
      }
      throw new ShrtnrError(res.status, serverMessage);
    }

    // fetch settles once headers arrive; the body streams afterward, so a
    // connection reset mid-transfer fails here rather than at the call
    // above. Read and parse in separate steps to keep the two apart: a
    // transport failure reports status 0 like every other network error,
    // and only a body that arrived intact but isn't JSON carries the
    // response status.
    const text = await this.readBody(res);
    // Every JSON call feeds a model or a list, so no caller can consume a
    // 204: it is a body of the wrong shape like any other empty body. The
    // transport used to return undefined for it ahead of the shape check
    // below, which a list method then handed to its caller typed as an
    // array. A stripped body on a 200 (a proxy that drops the body off some
    // 2xx responses) lands here for the same reason.
    if (text === "") {
      throw new ShrtnrError(res.status, "Empty response body");
    }
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new ShrtnrError(res.status, `Invalid JSON response: ${msg}`);
    }
    // A body that is valid JSON but of the wrong container type (a bare
    // scalar such as null, a number, a string or a bool; an array where a
    // single resource is expected; an object where a list is expected)
    // passes the parse above unchanged. Left alone, keysToCamel() returned
    // it as-is and the caller got e.g. `[]` typed as `Link`, crashing on
    // the first field access instead of the documented ShrtnrError.
    if (shape === "array") {
      if (!Array.isArray(json)) {
        throw new ShrtnrError(res.status, "Response body is not a JSON array");
      }
    } else if (typeof json !== "object" || json === null || Array.isArray(json)) {
      throw new ShrtnrError(res.status, "Response body is not a JSON object");
    }
    return keysToCamel(json) as T;
  }

  async requestText(
    method: string,
    path: string,
    query?: Record<string, string | undefined>,
  ): Promise<string> {
    const url = this.buildUrl(path, query);
    const headers: Record<string, string> = {
      Authorization: this.authHeader,
      "X-Client": CLIENT_HEADER,
    };

    let res: Response;
    try {
      res = await this.fetchFn(url, { method, headers });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new ShrtnrError(0, msg);
    }

    if (!res.ok) {
      // Read and parse in separate steps, same as the success path below: a
      // connection reset while streaming an error body is a transport
      // failure (status 0), not the server's declared HTTP status.
      const text = await this.readBody(res);
      let serverMessage = `HTTP ${res.status}`;
      try {
        const json = JSON.parse(text) as { error?: string };
        if (typeof json.error === "string") serverMessage = json.error;
      } catch {
        // ignore parse failure; keep default message
      }
      throw new ShrtnrError(res.status, serverMessage);
    }

    return this.readBody(res);
  }

  private async readBody(res: Response): Promise<string> {
    try {
      return await res.text();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new ShrtnrError(0, msg);
    }
  }

  private buildUrl(path: string, query?: Record<string, string | undefined>): string {
    const base = `${this.baseUrl}${path}`;
    if (!query) return base;
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined) params.set(k, v);
    }
    const qs = params.toString();
    return qs ? `${base}?${qs}` : base;
  }
}
