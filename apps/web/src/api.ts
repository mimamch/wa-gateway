import { hc, type ClientResponse } from "hono/client";
import type { RestApi } from "../../server/src/routes/rest.ts";

export const api = hc<RestApi>("/rest");

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

type Ok<R> = R extends ClientResponse<infer T, infer S, any> ? (S extends 200 ? T : never) : never;

/** Await a typed hono client call; non-2xx responses throw ApiError with the server's message. */
export const call = async <R extends ClientResponse<any, any, any>>(request: Promise<R>): Promise<Ok<R>> => {
  const res = await request;
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new ApiError(body?.message || `Request failed (${res.status})`, res.status);
  }
  return res.json();
};
