/**
 * RoStudio-AI bridge session authentication.
 *
 * The bridge binds to 127.0.0.1 only. A random per-session token is generated
 * at startup and must be presented by the plugin and UI via the
 * `Authorization: Bearer <session-token>` header (or `X-Session-Token`).
 * This prevents local-origin spoofing between unrelated localhost clients.
 */

import * as crypto from "crypto";

const SESSION_TOKEN_LENGTH = 32; // bytes -> 44 char base64url

let sessionToken: string | null = null;
let startedAt: number | null = null;

export function generateSessionToken(): string {
  return crypto.randomBytes(SESSION_TOKEN_LENGTH).toString("base64url");
}

export function initSession(): void {
  sessionToken = generateSessionToken();
  startedAt = Date.now();
}

export function getSessionToken(): string | null {
  return sessionToken;
}

export function getStartedAt(): number | null {
  return startedAt;
}

export function requireSessionToken(headers: Record<string, string | string[] | undefined>): { ok: true; token: string } | { ok: false; error: string } {
  const raw =
    headers["authorization"] ??
    headers["x-session-token"] ??
    headers["Authorization"] ??
    headers["X-Session-Token"];

  let provided: string | undefined;
  if (typeof raw === "string") {
    provided = raw.startsWith("Bearer ") ? raw.slice(7) : raw;
  } else if (Array.isArray(raw)) {
    provided = raw[0]?.startsWith("Bearer ") ? raw[0].slice(7) : raw[0];
  }

  if (!sessionToken) {
    return { ok: false, error: "Bridge session not initialized" };
  }
  if (!provided || provided !== sessionToken) {
    return { ok: false, error: "Invalid or missing session token" };
  }
  return { ok: true, token: provided };
}

export function sessionHeaders(): Record<string, string> {
  if (!sessionToken) throw new Error("Session not initialized");
  return { Authorization: `Bearer ${sessionToken}` };
}
