import { cookies, headers } from "next/headers"
import { v4 as uuid } from "uuid"
import { isLocalHostname } from "@/lib/utils"

// The demo has no login, so the server gives each browser session its own
// external user ID in an httpOnly cookie. Server actions and the API proxy
// read the ID from this cookie, never from the request, so a caller cannot act
// for another external user. In a real app, take the ID from your auth session.
const COOKIE_NAME = "pd_demo_external_user_id"
const COOKIE_PATH = "/connect/demo" // next.config.mjs basePath

// Set to pin one external user ID for local debugging (read on the server).
const overrideId = () => process.env.NEXT_PUBLIC_EXTERNAL_USER_ID || undefined

export async function isLocalRequest(): Promise<boolean> {
  const host = ((await headers()).get("host") ?? "").split(":")[0]
  return isLocalHostname(host)
}

async function writeCookie(id: string) {
  const local = await isLocalRequest()
  ;(await cookies()).set(COOKIE_NAME, id, {
    httpOnly: true,
    sameSite: "lax",
    secure: !local,
    path: COOKIE_PATH,
    // Session cookie: a new browser session gets a new demo user.
  })
}

// Reads the session's external user ID. Pass create: true only from a server
// action or route handler, because only those can set cookies.
export async function getSessionExternalUserId(
  { create = false }: { create?: boolean } = {},
): Promise<string | undefined> {
  const pinned = overrideId()
  if (pinned) return pinned

  const existing = (await cookies()).get(COOKIE_NAME)?.value
  if (existing || !create) return existing

  const id = `demo-${uuid()}`
  await writeCookie(id)
  return id
}

export async function requireSessionExternalUserId(): Promise<string> {
  const id = await getSessionExternalUserId({ create: true })
  if (!id) throw new Error("No demo session")
  return id
}

export async function rotateSessionExternalUserId(): Promise<string> {
  const pinned = overrideId()
  if (pinned) return pinned
  const id = `demo-${uuid()}`
  await writeCookie(id)
  return id
}

// Server actions keep their externalUserId parameter so the demo UI can show
// it, but the value is not trusted: the session's ID is used instead. On
// localhost only, a different requested ID is honored, so you can debug
// against an existing external user (for example in the proxy request builder).
export async function resolveExternalUserId(requested?: string): Promise<string> {
  const sessionId = await requireSessionExternalUserId()
  if (requested && requested !== sessionId && (await isLocalRequest())) {
    return requested
  }
  return sessionId
}
