import { PipedreamClient } from "@pipedream/sdk"
import { env } from "@/lib/env";

// Module-level singleton so the OAuthTokenProvider's cached token is reused
// across warm function invocations instead of making a new /oauth/token request
// on every server action call.
let _client: PipedreamClient | undefined

export const backendClient = () => {
  if (!_client) {
    _client = new PipedreamClient({
      clientId: env.PIPEDREAM_CLIENT_ID,
      clientSecret: env.PIPEDREAM_CLIENT_SECRET,
      projectEnvironment: env.PIPEDREAM_PROJECT_ENVIRONMENT,
      projectId: env.PIPEDREAM_PROJECT_ID,
      ...(env.PIPEDREAM_API_HOST && { baseUrl: env.PIPEDREAM_API_HOST }),
    })
  }
  return _client
}

const apiHost = env.PIPEDREAM_API_HOST || "api.pipedream.com"
export const CONNECT_API_BASE_URL = apiHost.startsWith("http") ? apiHost : `https://${apiHost}`

// Calls the Connect REST API directly with the server's OAuth access token, for
// requests the SDK does not model. `path` starts with /v1/ and can include a
// query string.
export async function connectApiFetch(path: string, init: Pick<RequestInit, "method" | "body">) {
  return fetch(`${CONNECT_API_BASE_URL}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${await backendClient().rawAccessToken}`,
      "Content-Type": "application/json",
      "x-pd-environment": env.PIPEDREAM_PROJECT_ENVIRONMENT,
    },
    cache: "no-store",
  })
}
