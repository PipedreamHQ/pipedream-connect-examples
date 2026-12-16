import {
  createFrontendClient,
  type PipedreamClient,
  type PipedreamClientOpts,
  type StartConnectOpts,
} from "@pipedream/sdk/browser"
import { fetchToken, validateConnectToken } from "@/app/actions/backendClient"

const WORKDAY_FRONTEND_HOST =
  process.env.NEXT_PUBLIC_PIPEDREAM_WORKDAY_FRONTEND_HOST || "cdn.api.myworkday.com"

// connect-react's API calls (apps, components, configure, accounts) go to this
// app's server, which calls Pipedream with its own credentials and the
// session's external user. See app/api/pipedream/[...path]/route.ts.
// next.config.mjs basePath + route.
export const CONNECT_API_PROXY_BASE_URL = "/connect/demo/api/pipedream"

// The proxy authenticates with the session cookie, so the SDK's token is a
// placeholder that never reaches Pipedream.
const proxyTokenCallback = async () => ({
  token: "server-proxied",
  expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
  connectLinkUrl: "",
})

// Defer the server action out of React's render phase: Next.js server actions
// use startTransition, which can cause "Cannot update a component while
// rendering" errors when called during render.
const deferredFetchToken = () =>
  new Promise<Awaited<ReturnType<typeof fetchToken>>>((resolve, reject) => {
    setTimeout(() => fetchToken().then(resolve, reject), 0)
  })

// The proxy and server actions take the external user ID from the session
// cookie, so the browser never knows the real ID. The SDK and connect-react
// still need a value: this placeholder, which the server replaces.
export const SESSION_EXTERNAL_USER_ID = "session"

export type ConnectClientOpts = Omit<PipedreamClientOpts, "tokenCallback" | "baseUrl" | "externalUserId">

// Browser client for connect-react. Only connectAccount uses a Connect token,
// minted on demand with connect:accounts:write and a short TTL.
//
// Workday-official OAuth clients only connect from Connect pages served on the
// Workday domain, so their connectAccount iframe opens on WORKDAY_FRONTEND_HOST;
// every other client keeps opts.frontendHost.
export function createConnectClient(opts: ConnectClientOpts): PipedreamClient {
  const clientOpts: PipedreamClientOpts = {
    ...opts,
    externalUserId: SESSION_EXTERNAL_USER_ID,
    baseUrl: CONNECT_API_PROXY_BASE_URL,
    tokenCallback: proxyTokenCallback,
  }
  const client = createFrontendClient(clientOpts)
  const workdayClient = createFrontendClient({
    ...clientOpts,
    frontendHost: WORKDAY_FRONTEND_HOST,
  })

  const connectAccount = client.connectAccount.bind(client)
  client.connectAccount = async (connectOpts: StartConnectOpts) => {
    const token = connectOpts.token || (await deferredFetchToken()).token
    const validation = await validateConnectToken({
      token,
      appId: connectOpts.app,
      oauthAppId: connectOpts.oauthAppId,
      appOverrideId: connectOpts.appOverrideId,
    })

    return validation.oauthAppWorkdayOfficial
      ? workdayClient.connectAccount({ ...connectOpts, token })
      : connectAccount({ ...connectOpts, token })
  }

  return client
}
