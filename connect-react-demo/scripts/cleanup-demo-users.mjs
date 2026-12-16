#!/usr/bin/env node
// Deletes the demo's transient external users from the Pipedream project.
//
// Each browser session gets an external user ID `demo-<uuid>` (lib/session.ts).
// A session lasts at most 24 hours, so a demo external user created more than
// 24 hours ago (plus a margin) has no live session, and deleting it (with its
// connected accounts) cannot affect anyone using the demo. Other external
// users in the project are never touched: only IDs that match DEMO_ID exactly.
//
// Runs hourly from .github/workflows/cleanup-connect-react-demo-users.yml.
// Local dry run:
//   node --env-file=.env.local scripts/cleanup-demo-users.mjs --dry-run
//
// Env: PIPEDREAM_CLIENT_ID, PIPEDREAM_CLIENT_SECRET, PIPEDREAM_PROJECT_ID,
// PIPEDREAM_PROJECT_ENVIRONMENT, optional PIPEDREAM_API_HOST,
// MAX_DELETIONS (default 1000 per run).

const DEMO_ID = /^demo-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
// Must be at least SESSION_MAX_LIFETIME_SECONDS in lib/session.ts.
const MIN_AGE_MS = 25 * 60 * 60 * 1000
const PAGE_SIZE = 100
const DELETE_CONCURRENCY = 5

const dryRun = process.argv.includes("--dry-run")
const maxDeletions = Number(process.env.MAX_DELETIONS ?? 1000)

const required = [
  "PIPEDREAM_CLIENT_ID",
  "PIPEDREAM_CLIENT_SECRET",
  "PIPEDREAM_PROJECT_ID",
  "PIPEDREAM_PROJECT_ENVIRONMENT",
]
const missing = required.filter((name) => !process.env[name])
if (missing.length) {
  console.error(`Missing env: ${missing.join(", ")}`)
  process.exit(1)
}

const host = process.env.PIPEDREAM_API_HOST || "api.pipedream.com"
const projectId = process.env.PIPEDREAM_PROJECT_ID
const base = `https://${host}/v1/connect/${encodeURIComponent(projectId)}/users`

async function accessToken() {
  const res = await fetch(`https://${host}/v1/oauth/token`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      grant_type: "client_credentials",
      client_id: process.env.PIPEDREAM_CLIENT_ID,
      client_secret: process.env.PIPEDREAM_CLIENT_SECRET,
    }),
  })
  if (!res.ok) throw new Error(`OAuth token request failed: HTTP ${res.status}`)
  return (await res.json()).access_token
}

const token = await accessToken()
const headers = {
  authorization: `Bearer ${token}`,
  "x-pd-environment": process.env.PIPEDREAM_PROJECT_ENVIRONMENT,
}

// The list API's `q` does not match on a prefix, so page through all users.
async function* listUsers() {
  let after
  do {
    const url = new URL(base)
    url.searchParams.set("limit", String(PAGE_SIZE))
    if (after) url.searchParams.set("after", after)
    const res = await fetch(url, { headers })
    if (!res.ok) throw new Error(`List users failed: HTTP ${res.status}`)
    const body = await res.json()
    yield* body.data ?? []
    after = (body.data?.length ?? 0) === PAGE_SIZE ? body.page_info?.end_cursor : undefined
  } while (after)
}

const cutoff = Date.now() - MIN_AGE_MS
const expired = []
let scanned = 0
for await (const user of listUsers()) {
  scanned++
  const created = Date.parse(user.created_at ?? "")
  if (DEMO_ID.test(user.external_id) && Number.isFinite(created) && created < cutoff) {
    expired.push(user.external_id)
  }
}

const batch = expired.slice(0, maxDeletions)
console.log(
  `Scanned ${scanned} external users. ${expired.length} expired demo users; ` +
    `${dryRun ? "would delete" : "deleting"} ${batch.length}.`,
)

let deleted = 0
let failed = 0
if (!dryRun) {
  // The workers share one iterator, so each ID is deleted once.
  const queue = batch.values()
  const worker = async () => {
    for (const externalId of queue) {
      const res = await fetch(`${base}/${encodeURIComponent(externalId)}`, {
        method: "DELETE",
        headers,
      })
      // 404: already gone, which is the goal.
      if (res.ok || res.status === 404) {
        deleted++
      } else {
        failed++
        console.error(`Delete ${externalId} failed: HTTP ${res.status}`)
      }
    }
  }
  await Promise.all(Array.from({ length: DELETE_CONCURRENCY }, worker))
  console.log(`Deleted ${deleted}, failed ${failed}.`)
}

if (failed) process.exit(1)
