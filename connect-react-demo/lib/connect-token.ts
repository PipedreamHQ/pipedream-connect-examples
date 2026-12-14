import { backendClient } from "@/lib/backend-client"
import { env } from "@/lib/env"

// Connect tokens go to the browser, so each one gets only the scopes and the
// lifetime its use needs. The rest of the Connect API (apps, components,
// configure, accounts, run, deploy, proxy) is called by this server with its
// OAuth credentials: see app/api/pipedream/[...path]/route.ts and
// app/actions/backendClient.ts.
// https://pipedream.com/docs/connect/api-reference/authentication#connect-token-scopes

// Main demo + file picker pages: the browser only opens the Connect iframe.
//
// TTL: the token is minted when the user clicks Connect and used right away.
// It must stay valid until the account is created. For OAuth apps, Pipedream
// reads it again at the OAuth callback to send the webhook and the success
// redirect. For API-key apps, the user submits the form with it, which can
// take minutes while they find the key. Pipedream consumes the write scope
// once the account is created, so the token cannot connect a second account.
export const CONNECT_ACCOUNT_TOKEN = {
  scope: "connect:accounts:write",
  expiresIn: 10 * 60,
} as const

// File picker share link: the link carries the token to another browser that
// has no session with this server, so that page calls the Connect API with
// the token. It connects an account and configures the file picker's props
// (connect:actions:* is the only scope that allows configureProp). The link
// must stay usable until the recipient opens it.
export const FILE_PICKER_LINK_TOKEN = {
  scope: "connect:accounts:write connect:actions:*",
  expiresIn: 60 * 60,
} as const

const allowedOrigins = ([
  process.env.VERCEL_URL,
  process.env.VERCEL_BRANCH_URL,
  process.env.VERCEL_PROJECT_PRODUCTION_URL,
  ...env.PIPEDREAM_ALLOWED_ORIGINS,
].filter(Boolean) as string[]).map((origin) =>
  origin.startsWith("http") ? origin : `https://${origin}`)

export async function createConnectToken(opts: {
  externalUserId: string
  scope: string
  expiresIn: number
  successRedirectUri?: string
}) {
  return backendClient().tokens.create({
    externalUserId: opts.externalUserId,
    allowedOrigins,
    webhookUri: process.env.PIPEDREAM_CONNECT_WEBHOOK_URI,
    ...(opts.successRedirectUri && { successRedirectUri: opts.successRedirectUri }),
    scope: opts.scope,
    expiresIn: opts.expiresIn,
  })
}
