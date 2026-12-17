import { createHmac, timingSafeEqual } from "crypto"
import { cookies, headers } from "next/headers"
import { v4 as uuid } from "uuid"
import { env } from "@/lib/env"
import { isLocalHostname } from "@/lib/utils"

// The demo has no login, so the server gives each browser session its own
// external user ID in an httpOnly cookie. Server actions and the API proxy
// read the ID from this cookie, never from the request, so a caller cannot act
// for another external user. In a real app, take the ID from your auth session.
//
// The ID is not a secret (logs and webhooks show it), so the cookie value is
// "<id>.<createdAt>.<issuedAt>.<signature>". Without the server secret, nobody
// can make a cookie for an ID they only know. The server also checks both
// times, so a copied cookie stops working even if the browser keeps it.
const COOKIE_NAME = "pd_demo_external_user_id"
const COOKIE_PATH = "/connect/demo" // next.config.mjs basePath
// Idle timeout: server actions and proxy calls set the cookie again with a new
// maxAge, so the session ends after 1 hour without use.
const MAX_AGE_SECONDS = 60 * 60
// Set the cookie again only when it is older than this. A cookie set in a
// server action makes Next.js render the page again, so do not do it on each
// call. The idle timeout is thus between 55 and 60 minutes.
const REFRESH_AFTER_SECONDS = 5 * 60
// Absolute limit, however active the session is. The cleanup job
// (scripts/cleanup-demo-users.mjs) deletes demo external users created more
// than this long ago, so it never deletes a live session's accounts.
export const SESSION_MAX_LIFETIME_SECONDS = 24 * 60 * 60

// Signing key derived from the existing client secret, so the demo needs no
// new env var. The label keeps this key separate from other uses of the secret.
let signingKey: Buffer | undefined
function key(): Buffer {
  signingKey ??= createHmac("sha256", env.PIPEDREAM_CLIENT_SECRET)
    .update("connect-react-demo session v1")
    .digest()
  return signingKey
}

function sign(payload: string): string {
  return createHmac("sha256", key()).update(payload).digest("base64url")
}

const nowSeconds = () => Math.floor(Date.now() / 1000)

type Session = { id: string; createdAt: number; issuedAt: number }

// Returns the session if the cookie value has a valid signature, was issued
// within the idle timeout and was created within the absolute limit.
function verify(value: string | undefined): Session | undefined {
  if (!value) return undefined
  const sigDot = value.lastIndexOf(".")
  if (sigDot <= 0) return undefined
  const payload = value.slice(0, sigDot)
  // Compare the encoded strings: base64url decoding ignores stray characters.
  const given = Buffer.from(value.slice(sigDot + 1))
  const expected = Buffer.from(sign(payload))
  // timingSafeEqual throws on a length mismatch, so check the length first.
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return undefined

  const parts = payload.split(".")
  if (parts.length !== 3) return undefined
  const [id, createdAt, issuedAt] = [parts[0], Number(parts[1]), Number(parts[2])]
  const now = nowSeconds()
  const valid = (t: number, maxAge: number) =>
    Number.isInteger(t) && now - t >= -60 && now - t <= maxAge
  if (!id || !valid(issuedAt, MAX_AGE_SECONDS) || !valid(createdAt, SESSION_MAX_LIFETIME_SECONDS)) {
    return undefined
  }
  return { id, createdAt, issuedAt }
}

export async function isLocalRequest(): Promise<boolean> {
  const host = ((await headers()).get("host") ?? "").split(":")[0]
  return isLocalHostname(host)
}

async function writeCookie(id: string, createdAt: number) {
  const local = await isLocalRequest()
  const now = nowSeconds()
  const payload = `${id}.${createdAt}.${now}`
  ;(await cookies()).set(COOKIE_NAME, `${payload}.${sign(payload)}`, {
    httpOnly: true,
    sameSite: "lax",
    secure: !local,
    path: COOKIE_PATH,
    maxAge: Math.min(MAX_AGE_SECONDS, createdAt + SESSION_MAX_LIFETIME_SECONDS - now),
  })
}

// Returns the session's external user ID. A missing, malformed, badly signed
// or expired cookie starts a new session. Call only from a server action or
// route handler, because only those can set cookies.
export async function sessionExternalUserId(): Promise<string> {
  // Set to pin one external user ID for local debugging (read on the server).
  const pinned = process.env.NEXT_PUBLIC_EXTERNAL_USER_ID
  if (pinned) return pinned

  const session = verify((await cookies()).get(COOKIE_NAME)?.value)
  if (session && nowSeconds() - session.issuedAt < REFRESH_AFTER_SECONDS) return session.id
  const id = session?.id ?? `demo-${uuid()}`
  await writeCookie(id, session?.createdAt ?? nowSeconds())
  return id
}
