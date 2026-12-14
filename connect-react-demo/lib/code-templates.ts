export interface CodeTemplateData {
  externalUserId: string
  componentKey?: string
  configuredProps: Record<string, any>
  selectedComponentType: "action" | "trigger"
  webhookUrl?: string
  hideOptionalProps?: boolean
  enableDebugging?: boolean
  propNames?: string[]
}

export const generateComponentCode = (data: CodeTemplateData) => {
  if (!data.componentKey) {
    return `// Select an app and component to see the implementation code

import { SelectApp, SelectComponent } from "@pipedream/connect-react"
import { useState } from "react"

function AppSelector() {
  const [selectedApp, setSelectedApp] = useState()
  const [selectedComponent, setSelectedComponent] = useState()

  return (
    <div className="space-y-4">
      <div>
        <label className="block text-sm font-medium mb-2">
          Choose an app
        </label>
        <SelectApp
          value={selectedApp}
          onChange={setSelectedApp}
        />
      </div>

      {selectedApp && (
        <div>
          <label className="block text-sm font-medium mb-2">
            Choose a ${data.selectedComponentType}
          </label>
          <SelectComponent
            app={selectedApp}
            componentType="${data.selectedComponentType}"
            value={selectedComponent}
            onChange={setSelectedComponent}
          />
        </div>
      )}
    </div>
  )
}`
  }

  const optionalProps = [
    data.hideOptionalProps && `        hideOptionalProps={true}`,
    data.enableDebugging && `        enableDebugging={true}`,
    data.propNames?.length && `        propNames={${JSON.stringify(data.propNames)}}`,
  ].filter(Boolean).join('\n')

  const webhookUrlLine = data.selectedComponentType === "trigger"
    ? `\n      webhookUrl: "${data.webhookUrl || 'https://your-app.com/webhook'}",`
    : ""

  return `import { ComponentForm, useComponent } from "@pipedream/connect-react"
import { useState } from "react"
import { ${data.selectedComponentType === "action" ? "runAction" : "deployTrigger"} } from "./actions"

function MyComponent() {
  const [configuredProps, setConfiguredProps] = useState(${JSON.stringify(data.configuredProps, null, 2).replace(/\n/g, '\n  ')})

  const { component } = useComponent({
    key: "${data.componentKey}"
  })

  const handleSubmit = async (ctx) => {
    // Runs on your server (actions.ts). The browser never holds a token
    // that can ${data.selectedComponentType === "action" ? "run actions" : "deploy triggers"}.
    const result = await ${data.selectedComponentType === "action" ? "runAction" : "deployTrigger"}({
      id: "${data.componentKey}",
      configuredProps: ctx.configuredProps,${webhookUrlLine}
    })

    // Handle success - show toast, redirect, etc.
  }

  return (
    <div className="max-w-2xl mx-auto p-6">
      <ComponentForm
        externalUserId="${data.externalUserId}"
        component={component}
        configuredProps={configuredProps}
        onUpdateConfiguredProps={setConfiguredProps}${optionalProps ? '\n' + optionalProps : ''}
        onSubmit={handleSubmit}
      />
    </div>
  )
}`
}

export const generateSetupCode = (externalUserId: string) => `"use client"

import { FrontendClientProvider } from "@pipedream/connect-react"
import { createFrontendClient } from "@pipedream/sdk/browser"

async function fetchConnectToken() {
  const response = await fetch("/api/connect/token", { method: "POST" })
  return response.json() // { token, expiresAt }
}

export function ClientProvider({ children }) {
  const client = createFrontendClient({
    externalUserId: "${externalUserId}", // Display only: your server decides the user
    // connect-react's API calls (apps, components, configure props, accounts)
    // go to your server, which calls Pipedream with its own credentials.
    // See api/pipedream/[...path]/route.ts.
    baseUrl: "/api/pipedream",
    // The proxy authenticates with your app's session, so no Connect token
    // is sent for these calls.
    tokenCallback: async () => ({ token: "unused", expiresAt: new Date(Date.now() + 864e5) }),
  })

  // Connecting an account is the one step that needs a Connect token in the
  // browser: the Connect iframe uses it. Mint it on demand.
  const connectAccount = client.connectAccount.bind(client)
  client.connectAccount = async (opts) =>
    connectAccount({ ...opts, token: opts.token ?? (await fetchConnectToken()).token })

  return (
    <FrontendClientProvider client={client}>
      {children}
    </FrontendClientProvider>
  )
}`

const backendClientCode = `import { PipedreamClient } from "@pipedream/sdk"

const pd = new PipedreamClient({
  clientId: process.env.PIPEDREAM_CLIENT_ID!,
  clientSecret: process.env.PIPEDREAM_CLIENT_SECRET!,
  projectEnvironment: process.env.PIPEDREAM_PROJECT_ENVIRONMENT!,
  projectId: process.env.PIPEDREAM_PROJECT_ID!,
})`

export const generateApiCode = (_externalUserId: string) => `import { NextResponse } from "next/server"
${backendClientCode}

export async function POST() {
  // Take the user from your auth session, never from the request body
  const externalUserId = await getCurrentUserId()

  const { token, expiresAt } = await pd.tokens.create({
    externalUserId,
    // Only what the browser does with the token: connect an account
    scope: "connect:accounts:write",
    // Minted on click, used right away. Long enough for a slow OAuth login
    // or for the user to find an API key.
    expiresIn: 10 * 60,
    allowedOrigins: ["https://your-app.com"],
  })

  return NextResponse.json({ token, expiresAt })
}`

export const generateProxyCode = () => `import { NextRequest, NextResponse } from "next/server"
${backendClientCode}

// Only the endpoints connect-react needs. Running actions, deploying
// triggers and the Connect proxy are not reachable from the browser.
const RULES = [
  { method: "GET", pattern: /^apps(\\/[\\w.-]+)?$/ },
  { method: "GET", pattern: /^components(\\/[\\w.-]+)?$/, project: true },
  { method: "POST", pattern: /^components\\/(configure|props)$/, project: true, user: "body" },
  { method: "GET", pattern: /^accounts$/, project: true, user: "query" },
]

async function handle(req: NextRequest) {
  // /api/pipedream/v1/connect/<project?>/<path>
  const segments = req.nextUrl.pathname.split("/").filter(Boolean).slice(4)
  if (segments[0]?.startsWith("proj_")) segments.shift()
  const path = segments.join("/")
  const rule = RULES.find((r) => r.method === req.method && r.pattern.test(path))
  if (!rule) return NextResponse.json({ error: "Not allowed" }, { status: 403 })

  // The user comes from your session, never from the browser
  const externalUserId = await getCurrentUserId()

  const url = new URL(
    rule.project ? \`/v1/connect/\${process.env.PIPEDREAM_PROJECT_ID}/\${path}\` : \`/v1/connect/\${path}\`,
    "https://api.pipedream.com",
  )
  req.nextUrl.searchParams.forEach((v, k) => {
    if (k !== "external_user_id" && k !== "include_credentials") url.searchParams.append(k, v)
  })
  if (rule.user === "query") url.searchParams.set("external_user_id", externalUserId)

  let body
  if (req.method === "POST") {
    body = JSON.stringify({ ...(await req.json()), external_user_id: externalUserId })
  }

  const resp = await fetch(url, {
    method: req.method,
    headers: {
      Authorization: \`Bearer \${await pd.rawAccessToken}\`,
      "Content-Type": "application/json",
      "x-pd-environment": process.env.PIPEDREAM_PROJECT_ENVIRONMENT!,
    },
    body,
  })
  return new NextResponse(resp.body, { status: resp.status })
}

export const GET = handle
export const POST = handle`

export const generateServerActionsCode = () => `"use server"

${backendClientCode}

// The user comes from your session, never from the caller.
export async function runAction(opts: { id: string; configuredProps: Record<string, unknown> }) {
  const externalUserId = await getCurrentUserId()
  return pd.actions.run({ ...opts, externalUserId })
}

export async function deployTrigger(opts: { id: string; configuredProps: Record<string, unknown>; webhookUrl?: string }) {
  const externalUserId = await getCurrentUserId()
  return pd.triggers.deploy({ ...opts, externalUserId })
}`

export const CODE_FILES = [
  {
    id: "current",
    name: "MyComponent.tsx",
    description: "Main React component that renders the integration form and handles user interactions",
    icon: "📄"
  },
  {
    id: "setup",
    name: "ClientProvider.tsx",
    description: "Provider that points connect-react at your server and mints a Connect token only to connect accounts",
    icon: "⚙️"
  },
  {
    id: "actions",
    name: "actions.ts",
    description: "Server actions that run actions and deploy triggers for the signed-in user",
    icon: "🖥️"
  },
  {
    id: "proxy",
    name: "api/pipedream/[...path]/route.ts",
    description: "Server proxy for connect-react's API calls, limited to the endpoints it needs",
    icon: "🛡️"
  },
  {
    id: "api",
    name: "api/connect/token/route.ts",
    description: "Backend endpoint that mints a short-lived Connect token scoped to connecting accounts",
    icon: "🔗"
  }
] as const
