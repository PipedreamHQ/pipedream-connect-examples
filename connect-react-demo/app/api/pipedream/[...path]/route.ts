import { type NextRequest, NextResponse } from "next/server"
import { connectApiFetch } from "@/lib/backend-client"
import { env } from "@/lib/env"
import { sessionExternalUserId } from "@/lib/session"

// Server-side proxy for the Connect API calls that @pipedream/connect-react
// makes. The browser SDK client points its baseUrl here (lib/connect-client.ts)
// and holds no Connect token for these calls. This route:
//
// - allows only the endpoints connect-react needs to render and configure
//   forms. Running actions, deploying triggers, the Connect proxy, and every
//   other endpoint are refused; the demo calls those through server actions;
// - sets the external user ID from the server session, ignoring any value
//   the browser sends;
// - calls Pipedream with the server's OAuth access token.
//
// Account connection (connectAccount) stays in the browser, because the
// Connect iframe needs a token. That token has only connect:accounts:write.

const ROUTE_PREFIX = "/api/pipedream/" // nextUrl.pathname excludes the basePath

type Rule = {
  method: "GET" | "POST"
  // Matches the path after /v1/connect/.
  pattern: RegExp
  // Where the external user ID goes, for endpoints that act for a user.
  user?: "query" | "body"
  projectScoped: boolean
}

const RULES: Rule[] = [
  // apps.list, apps.retrieve
  { method: "GET", pattern: /^apps$/, projectScoped: false },
  { method: "GET", pattern: /^apps\/[^/]+$/, projectScoped: false },
  // components.list, components.retrieve
  { method: "GET", pattern: /^components$/, projectScoped: true },
  { method: "GET", pattern: /^components\/[^/]+$/, projectScoped: true },
  // components.configureProp, components.reloadProps
  { method: "POST", pattern: /^components\/configure$/, user: "body", projectScoped: true },
  { method: "POST", pattern: /^components\/props$/, user: "body", projectScoped: true },
  // accounts.list (account selector in forms)
  { method: "GET", pattern: /^accounts$/, user: "query", projectScoped: true },
]

const SAFE_SEGMENT = /^[A-Za-z0-9_.-]+$/

// Query parameters the browser may not set.
const BLOCKED_QUERY_PARAMS = ["external_user_id", "include_credentials"]

// The browser SDK has no project ID, so its paths look like
// /v1/connect//components (Next.js answers those with a 308 to the single-slash
// path, which fetch follows). Normalize to "components".
function connectPath(pathname: string): string | null {
  if (!pathname.startsWith(ROUTE_PREFIX)) return null
  const segments = pathname.slice(ROUTE_PREFIX.length).split("/").filter(Boolean)
  if (segments[0] !== "v1" || segments[1] !== "connect") return null
  const rest = segments.slice(2)
  // App slugs and component keys only: no encoded slashes, dots-only or other
  // characters that could change the upstream path.
  if (!rest.every((seg) => SAFE_SEGMENT.test(seg) && !/^\.+$/.test(seg))) return null
  return rest.join("/")
}

async function handle(req: NextRequest) {
  // CSRF: browsers send Sec-Fetch-Site. Allow only our own origin ("none" is a
  // typed URL or bookmark). Refuse "same-site" too: SameSite=Lax sends the
  // cookie from sibling subdomains. Non-browser clients send no header, and
  // they have a cookie only if they took it themselves.
  const site = req.headers.get("sec-fetch-site")
  if (site !== null && site !== "same-origin" && site !== "none") {
    return NextResponse.json({ error: "Cross-origin request refused" }, { status: 403 })
  }

  const path = connectPath(req.nextUrl.pathname)
  const rule = path ? RULES.find((r) => r.method === req.method && r.pattern.test(path)) : undefined
  if (!rule) {
    return NextResponse.json(
      { error: `${req.method} ${path ?? req.nextUrl.pathname} is not available from the browser` },
      { status: 403 },
    )
  }

  const externalUserId = await sessionExternalUserId()

  const query = new URLSearchParams()
  for (const [key, value] of req.nextUrl.searchParams) {
    if (!BLOCKED_QUERY_PARAMS.includes(key)) query.append(key, value)
  }
  if (rule.user === "query") query.set("external_user_id", externalUserId)
  const qs = query.toString()

  let body: string | undefined
  if (req.method === "POST") {
    let json: Record<string, unknown>
    try {
      json = await req.json()
    } catch {
      return NextResponse.json({ error: "Request body must be JSON" }, { status: 400 })
    }
    if (json === null || typeof json !== "object" || Array.isArray(json)) {
      return NextResponse.json({ error: "Request body must be a JSON object" }, { status: 400 })
    }
    if (rule.user === "body") json.external_user_id = externalUserId
    body = JSON.stringify(json)
  }

  const resp = await connectApiFetch(
    `/v1/connect/${rule.projectScoped ? `${env.PIPEDREAM_PROJECT_ID}/` : ""}${path}${qs ? `?${qs}` : ""}`,
    { method: req.method, body },
  )

  return new NextResponse(resp.body, {
    status: resp.status,
    headers: { "Content-Type": resp.headers.get("content-type") ?? "application/json" },
  })
}

export const GET = handle
export const POST = handle
