"use server"

import { env } from "@/lib/env";
import { backendClient } from "@/lib/backend-client";
import {
  CONNECT_ACCOUNT_TOKEN,
  FILE_PICKER_LINK_TOKEN,
  createConnectToken,
} from "@/lib/connect-token";
import {
  resolveExternalUserId,
  requireSessionExternalUserId,
  rotateSessionExternalUserId,
} from "@/lib/session";
import { isLocalHostname } from "@/lib/utils";
import { headers } from "next/headers";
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

export type FetchTokenOpts = {
  externalUserId: string
  successRedirectUri?: string
}

export type ProxyRequestOpts = {
  externalUserId: string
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

// The demo session's external user ID (httpOnly cookie, created on first call).
export const getDemoExternalUserId = async () => requireSessionExternalUserId()

// Starts over as a new demo user.
export const resetDemoExternalUserId = async () => rotateSessionExternalUserId()

// Token for connectAccount only (connect:accounts:write, 10 min). The
// externalUserId in opts is ignored: the token is for the session's user.
export const fetchToken = async (opts: Partial<FetchTokenOpts> = {}) => {
  return createConnectToken({
    ...CONNECT_ACCOUNT_TOKEN,
    externalUserId: await requireSessionExternalUserId(),
    successRedirectUri: opts.successRedirectUri,
  })
}

// Token embedded in a file picker share link (see FILE_PICKER_LINK_TOKEN).
export const fetchFilePickerLinkToken = async (opts: Partial<FetchTokenOpts> = {}) => {
  return createConnectToken({
    ...FILE_PICKER_LINK_TOKEN,
    externalUserId: await requireSessionExternalUserId(),
    successRedirectUri: opts.successRedirectUri,
  })
}

const _proxyRequest = async (opts: ProxyRequestOpts): Promise<ActionResult<any>> => {
  const serverClient = backendClient()

  const baseRequest = {
    url: opts.url,
    externalUserId: await resolveExternalUserId(opts.externalUserId),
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

export const proxyRequest = _proxyRequest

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

export type GetAccountCredentialsOpts = {
  externalUserId: string
  accountId: string
}

export const getAccountCredentials = async (opts: GetAccountCredentialsOpts) => {
  const serverClient = backendClient()
  const externalUserId = await resolveExternalUserId(opts.externalUserId)

  try {
    // Use list with filters to get the account with credentials
    // This ensures we're scoped to the correct external user
    const accountsPage = await serverClient.accounts.list({
      externalUserId,
      includeCredentials: true,
    })

    // Find the specific account by ID
    const account = accountsPage.data.find(a => a.id === opts.accountId)
    if (!account) {
      throw new Error(`Account ${opts.accountId} not found for user ${externalUserId}`)
    }

    return account.credentials
  } catch (error: any) {
    console.error("Failed to get account credentials:", error)
    throw new Error(error.message || "Failed to get account credentials")
  }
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

export const runAction = async (opts: RunActionOpts): Promise<ActionResult<any>> => {
  const serverClient = backendClient()
  const externalUserId = await resolveExternalUserId(opts.externalUserId)
  console.log("[actions.run] called", { id: opts.id, externalUserId })
  try {
    return { data: toSerializableResult("actions.run", await serverClient.actions.run({ ...opts, externalUserId })) }
  } catch (error: any) {
    return { error: toActionError("actions.run", error) }
  }
}

export const deployTrigger = async (opts: DeployTriggerOpts): Promise<ActionResult<any>> => {
  const serverClient = backendClient()
  const externalUserId = await resolveExternalUserId(opts.externalUserId)
  console.log("[triggers.deploy] called", { externalUserId })
  try {
    return { data: toSerializableResult("triggers.deploy", await serverClient.triggers.deploy({ ...opts, externalUserId })) }
  } catch (error: any) {
    return { error: toActionError("triggers.deploy", error) }
  }
}

export const listAccounts = async (opts: { externalUserId: string; app?: string; oauthAppId?: string }): Promise<ActionResult<any>> => {
  const serverClient = backendClient()
  const externalUserId = await resolveExternalUserId(opts.externalUserId)
  console.log("[accounts.list] called", { externalUserId, app: opts.app, oauthAppId: opts.oauthAppId })
  try {
    const page = await serverClient.accounts.list({
      externalUserId,
      ...(opts.app && { app: opts.app }),
      ...(opts.oauthAppId && { oauthAppId: opts.oauthAppId }),
    })
    return { data: toSerializableResult("accounts.list", page.data) }
  } catch (error: any) {
    return { error: toActionError("accounts.list", error) }
  }
}

export const getProjectId = async () => env.PIPEDREAM_PROJECT_ID

// App overrides — local dev only. These mutate project config (overrides, OAuth
// clients), so refuse unless the request itself came to localhost. The client-side
// hostname check only hides the UI; this is what actually blocks a deployed build.
async function localOnly<T>(prefix: string, fn: () => Promise<T>): Promise<ActionResult<T>> {
  const host = ((await headers()).get("host") ?? "").split(":")[0]
  if (!isLocalHostname(host)) {
    return { error: { message: `${prefix} is only available on localhost`, status: 403 } }
  }
  try {
    return { data: toSerializableResult(prefix, await fn()) }
  } catch (error: any) {
    return { error: toActionError(prefix, error) }
  }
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
  const host = env.PIPEDREAM_API_HOST || "api.pipedream.com"
  const baseUrl = host.startsWith("http") ? host : `https://${host}`
  const resp = await fetch(`${baseUrl}/v1/connect/projects/${env.PIPEDREAM_PROJECT_ID}`, {
    method,
    headers: {
      Authorization: `Bearer ${await backendClient().rawAccessToken}`,
      "Content-Type": "application/json",
      "x-pd-environment": env.PIPEDREAM_PROJECT_ENVIRONMENT,
    },
    ...(body !== undefined && { body: JSON.stringify(body) }),
    cache: "no-store",
  })
  const text = await resp.text()
  let data: any = text
  try { data = JSON.parse(text) } catch { /* non-JSON body */ }
  if (!resp.ok) throw { statusCode: resp.status, body: data, message: resp.statusText }
  // Accept either a bare project or a { data: project } envelope
  const project = data?.data ?? data
  return {
    apiHost: baseUrl,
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

export type PostCallbackOpts = {
  callbackUri: string
  resourceProvider: string
  selectedFiles: Array<{
    name: string
    description?: string
    file_id: string
    web_url?: string
  }>
  metadata: {
    skill_id: string
    agent_id: string
    external_user_id: string
    auth_provision_id: string
  }
  configuredProps: Record<string, unknown>
}

export const postToCallback = async (opts: PostCallbackOpts) => {
  try {
    const resp = await fetch(opts.callbackUri, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        resource_provider: opts.resourceProvider,
        selected_files: opts.selectedFiles,
        metadata: {
          ...opts.metadata,
          pipedream_project_id: env.PIPEDREAM_PROJECT_ID,
        },
        configured_props: opts.configuredProps,
      }),
    })

    if (!resp.ok) {
      console.warn(`Callback POST failed with status ${resp.status}`)
    }
  } catch (error: any) {
    console.error("Failed to post to callback:", error)
    // Don't throw - this is fire-and-forget
  }
}
