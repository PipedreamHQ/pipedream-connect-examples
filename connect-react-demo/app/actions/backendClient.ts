"use server"

import { env } from "@/lib/env";
import { backendClient, CONNECT_API_BASE_URL, connectApiFetch } from "@/lib/backend-client";
import { createConnectToken } from "@/lib/connect-token";
import { isLocalRequest, sessionExternalUserId } from "@/lib/session";
import type {
  RunActionOpts,
  DeployTriggerOpts,
  AppOverride,
  CreateAppOverrideOpts,
  UpdateAppOverrideOpts,
  OauthApp,
  CreateOauthAppOpts,
  UpdateOauthAppOpts,
} from "@pipedream/sdk";

// Server actions take no external user ID: they act for the session's user
// (lib/session.ts).

export type ProxyRequestOpts = {
  accountId: string
  url: string
  method: string
  data?: any
  headers?: Record<string, string>
}

export type ActionError = {
  message: string
  status?: number
  data?: any
}

export type ActionResult<T> =
  | { data: T; error?: undefined }
  | { data?: undefined; error: ActionError }

// Creates the session cookie, or refreshes it. The browser calls this once
// before connect-react renders, so its first parallel API calls share one
// session. The ID stays on the server.
export const ensureDemoSession = async (): Promise<void> => {
  await sessionExternalUserId()
}

// Token for connectAccount only (connect:accounts:write, 10 min), for the
// session's user.
export const fetchToken = async () => createConnectToken(await sessionExternalUserId())

export const proxyRequest = async (opts: ProxyRequestOpts): Promise<ActionResult<any>> => {
  const serverClient = backendClient()

  const baseRequest = {
    url: opts.url,
    externalUserId: await sessionExternalUserId(),
    accountId: opts.accountId,
    ...(opts.headers && { headers: opts.headers }),
  }

  const method = opts.method.toUpperCase()

  try {
    let resp
    switch (method) {
      case "GET":
        resp = await serverClient.proxy.get(baseRequest)
        break
      case "POST":
        resp = await serverClient.proxy.post({
          ...baseRequest,
          body: opts.data,
        })
        break
      case "PUT":
        resp = await serverClient.proxy.put({
          ...baseRequest,
          body: opts.data,
        })
        break
      case "DELETE":
        resp = await serverClient.proxy.delete(baseRequest)
        break
      case "PATCH":
        resp = await serverClient.proxy.patch({
          ...baseRequest,
          body: opts.data,
        })
        break
      default:
        return { error: { message: `Unsupported HTTP method: ${method}` } }
    }

    return { data: resp }
  } catch (error: any) {
    console.error("[proxy] failed", { message: error.message, status: error.statusCode, body: error.body })
    return {
      error: {
        message: error.message || "Proxy request failed",
        status: error.statusCode,
        data: error.body,
      },
    }
  }
}

export const validateConnectToken = async (opts: {
  token: string
  appId: string
  oauthAppId?: string
  appOverrideId?: string
}) => {
  const serverClient = backendClient()
  return serverClient.tokens.validate(opts.token, {
    appId: opts.appId,
    oauthAppId: opts.oauthAppId,
    appOverrideId: opts.appOverrideId,
  })
}

// Strip undefined values and class instances so Next.js can serialize the
// server action response. JSON round-trip is the simplest safe way to do this.
function toSerializableResult<T>(prefix: string, value: T): T {
  try {
    const serialized = JSON.parse(JSON.stringify(value))
    console.log(`[${prefix}] success`, JSON.stringify(serialized).slice(0, 500))
    return serialized
  } catch (err: any) {
    console.error(`[${prefix}] serialization failed`, err.message, typeof value, JSON.stringify(Object.keys(value as any ?? {})))
    throw new Error(`${prefix} response could not be serialized: ${err.message}`)
  }
}

function toActionError(prefix: string, error: any): ActionError {
  const status = error.statusCode ?? error.status
  const body = error.body ?? error.data
  console.error(`[${prefix}] failed`, { status, body, message: error.message })
  // Summarize body: if it's a string (e.g. HTML from a gateway 502) just take the
  // first 200 chars; if it's an object, stringify it.
  let detail: string
  if (body == null) {
    detail = error.message ?? "unknown error"
  } else if (typeof body === "string") {
    detail = body.slice(0, 200)
  } else {
    detail = JSON.stringify(body)
  }
  return {
    message: `${prefix} failed (HTTP ${status ?? "unknown"}): ${detail}`,
    status,
    data: body,
  }
}

async function toActionResult<T>(prefix: string, fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { data: toSerializableResult(prefix, await fn()) }
  } catch (error: any) {
    return { error: toActionError(prefix, error) }
  }
}

// Runs fn for the session's external user.
async function forSessionUser<T>(
  prefix: string,
  details: Record<string, unknown>,
  fn: (externalUserId: string) => Promise<T>,
): Promise<ActionResult<T>> {
  const externalUserId = await sessionExternalUserId()
  console.log(`[${prefix}] called`, { externalUserId, ...details })
  return toActionResult(prefix, () => fn(externalUserId))
}

export const runAction = async (opts: Omit<RunActionOpts, "externalUserId">) =>
  forSessionUser("actions.run", { id: opts.id }, (externalUserId) =>
    backendClient().actions.run({ ...opts, externalUserId }))

export const deployTrigger = async (opts: Omit<DeployTriggerOpts, "externalUserId">) =>
  forSessionUser("triggers.deploy", {}, (externalUserId) =>
    backendClient().triggers.deploy({ ...opts, externalUserId }))

export const listAccounts = async (opts: { app?: string; oauthAppId?: string }) =>
  forSessionUser("accounts.list", opts, async (externalUserId) => {
    const page = await backendClient().accounts.list({
      externalUserId,
      ...(opts.app && { app: opts.app }),
      ...(opts.oauthAppId && { oauthAppId: opts.oauthAppId }),
    })
    return page.data
  })

// App overrides — local dev only. These mutate project config (overrides, OAuth
// clients), so refuse unless the request itself came to localhost. The client-side
// hostname check only hides the UI; this is what actually blocks a deployed build.
async function localOnly<T>(prefix: string, fn: () => Promise<T>): Promise<ActionResult<T>> {
  if (!(await isLocalRequest())) {
    return { error: { message: `${prefix} is only available on localhost`, status: 403 } }
  }
  return toActionResult(prefix, fn)
}

export type AppCustomField = {
  name: string
  label?: string
  description?: string
  type?: string
  optional?: boolean | null
  default?: unknown
}

export type AppOverridesContext = {
  app: { nameSlug: string; name: string; authType?: string; customFields: AppCustomField[] }
  overrides: AppOverride[]
  oauthApps: OauthApp[]
}

export const getAppOverridesContext = async (app: string) =>
  localOnly("appOverrides.context", async (): Promise<AppOverridesContext> => {
    const serverClient = backendClient()
    const [appResp, overrides, oauthApps] = await Promise.all([
      serverClient.apps.retrieve(app),
      serverClient.appOverrides.list({ app, limit: 100 }),
      serverClient.oauthApps.list({ app, limit: 100 }),
    ])
    let customFields: AppCustomField[] = []
    try {
      customFields = JSON.parse(appResp.data.customFieldsJson || "[]")
    } catch {
      // Malformed customFieldsJson — treat as no custom fields
    }
    const { nameSlug, name, authType } = appResp.data
    return {
      app: { nameSlug, name, authType, customFields },
      overrides: overrides.data,
      oauthApps: oauthApps.data,
    }
  })

export const createAppOverride = async (opts: CreateAppOverrideOpts) =>
  localOnly("appOverrides.create", () => backendClient().appOverrides.create(opts))

export const updateAppOverride = async (id: string, opts: UpdateAppOverrideOpts) =>
  localOnly("appOverrides.update", () => backendClient().appOverrides.update(id, opts))

export const deleteAppOverride = async (id: string) =>
  localOnly("appOverrides.delete", () => backendClient().appOverrides.delete(id).then(() => true))

// Creates the client with blank credentials so its redirect URI exists before the
// user registers it with the provider; credentials are set later via updateOauthApp.
export const createOauthApp = async (opts: Pick<CreateOauthAppOpts, "app" | "name">) =>
  localOnly("oauthApps.create", () =>
    backendClient().oauthApps.create({ ...opts, clientId: "", clientSecret: "" }))

export const updateOauthApp = async (id: string, opts: UpdateOauthAppOpts) =>
  localOnly("oauthApps.update", () => backendClient().oauthApps.update(id, opts))

// Project allowed email domains — local dev only, for testing. The SDK doesn't
// model `allowed_email_domains` yet (projects.update strips unknown keys), so hit
// the REST API directly. Move to the SDK once it supports the field.
async function projectRequest(method: "GET" | "PATCH", body?: unknown) {
  const resp = await connectApiFetch(`/v1/connect/projects/${env.PIPEDREAM_PROJECT_ID}`, {
    method,
    ...(body !== undefined && { body: JSON.stringify(body) }),
  })
  const text = await resp.text()
  let data: any = text
  try { data = JSON.parse(text) } catch { /* non-JSON body */ }
  if (!resp.ok) throw { statusCode: resp.status, body: data, message: resp.statusText }
  // Accept either a bare project or a { data: project } envelope
  const project = data?.data ?? data
  return {
    apiHost: CONNECT_API_BASE_URL,
    allowedEmailDomains: (project?.allowed_email_domains ?? null) as string[] | null,
    skipMissingEmail: Boolean(project?.skip_missing_email),
  }
}

export const getAllowedEmailDomains = async () =>
  localOnly("projects.allowedEmailDomains.get", () => projectRequest("GET"))

// Pass null to remove the allowlist (no domain check).
export const setAllowedEmailDomains = async (domains: string[] | null) =>
  localOnly("projects.allowedEmailDomains.set", () =>
    projectRequest("PATCH", { allowed_email_domains: domains }))

// When true, accounts whose OAuth response has no email skip the domain check
// instead of being rejected.
export const setSkipMissingEmail = async (skip: boolean) =>
  localOnly("projects.skipMissingEmail.set", () =>
    projectRequest("PATCH", { skip_missing_email: skip }))
