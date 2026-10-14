/**
 * Intake queue writes and queue HTTP reads stay off unless both are true:
 * 1. `INTAKE_PERSIST` is an explicit opt-in (`1`, `true`, or `yes`).
 * 2. The request is from loopback, or it presents a matching `INTAKE_TOKEN`.
 *
 * `NODE_ENV` is not a gate. Development still defaults to closed.
 */

import { timingSafeEqual } from "crypto";

export const INTAKE_PERSIST_ENV = "INTAKE_PERSIST";
export const INTAKE_TOKEN_ENV = "INTAKE_TOKEN";

export const INTAKE_QUEUE_HIDDEN = {
  persistAllowed: false as const,
  queued: 0,
  items: [] as [],
  note: "Queue reads are off unless INTAKE_PERSIST=1 and the request is from localhost or presents INTAKE_TOKEN.",
};

export type IntakeGateHeaders = {
  get(name: string): string | null;
};

export type IntakeGateRequest = {
  headers: IntakeGateHeaders;
};

function flagOn(value: string | undefined): boolean {
  if (!value) return false;
  const trimmed = value.trim().toLowerCase();
  return trimmed === "1" || trimmed === "true" || trimmed === "yes";
}

export type IntakeEnv = {
  [key: string]: string | undefined;
};

export function intakePersistEnabled(env: IntakeEnv = process.env): boolean {
  return flagOn(env[INTAKE_PERSIST_ENV]);
}

function hostnameOf(hostHeader: string | null): string {
  if (!hostHeader) return "";
  const value = hostHeader.trim().toLowerCase();
  if (value.startsWith("[")) {
    const close = value.indexOf("]");
    return close === -1 ? value : value.slice(1, close);
  }
  const colon = value.lastIndexOf(":");
  if (colon > 0 && /^\d+$/.test(value.slice(colon + 1))) {
    return value.slice(0, colon);
  }
  return value;
}

function isLoopbackHost(hostHeader: string | null): boolean {
  const host = hostnameOf(hostHeader);
  return host === "127.0.0.1" || host === "localhost" || host === "::1";
}

function isLoopbackAddress(value: string): boolean {
  const ip = value.trim().replace(/^::ffff:/i, "").split("%")[0] ?? "";
  return ip === "127.0.0.1" || ip === "::1" || ip === "localhost";
}

function allLoopback(value: string | null): boolean {
  if (!value || !value.trim()) return true;
  return value.split(",").every((part) => isLoopbackAddress(part));
}

function presentedToken(headers: IntakeGateHeaders): string | null {
  const named = headers.get("x-intake-token")?.trim();
  if (named) return named;
  const auth = headers.get("authorization")?.trim();
  if (!auth) return null;
  const match = /^bearer\s+(.+)$/i.exec(auth);
  const token = match?.[1]?.trim();
  return token || null;
}

function tokensEqual(expected: string, presented: string): boolean {
  const left = Buffer.from(expected, "utf8");
  const right = Buffer.from(presented, "utf8");
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export function intakeRequestAuthorized(
  request: IntakeGateRequest,
  env: IntakeEnv = process.env,
): boolean {
  const expected = env[INTAKE_TOKEN_ENV]?.trim() ?? "";
  if (expected) {
    const presented = presentedToken(request.headers);
    if (presented && tokensEqual(expected, presented)) return true;
  }

  const headers = request.headers;
  if (!isLoopbackHost(headers.get("host"))) return false;
  if (!allLoopback(headers.get("x-forwarded-for"))) return false;
  if (!allLoopback(headers.get("x-real-ip"))) return false;
  const forwardedHost = headers.get("x-forwarded-host");
  if (forwardedHost && !isLoopbackHost(forwardedHost.split(",")[0]?.trim() ?? null)) {
    return false;
  }
  return true;
}

/** Queue writes and queue HTTP reads. Fail closed when no request is given. */
export function intakePersistAllowed(
  env: IntakeEnv = process.env,
  request?: IntakeGateRequest,
): boolean {
  if (!intakePersistEnabled(env)) return false;
  if (!request) return false;
  return intakeRequestAuthorized(request, env);
}

export function intakePersistDeniedMessage(extra?: string): string {
  const parts = [
    "Queuing is off unless INTAKE_PERSIST=1 and the request is from localhost or presents INTAKE_TOKEN.",
    extra,
    "It does not write data/edges.json.",
  ];
  return parts.filter(Boolean).join(" ");
}
