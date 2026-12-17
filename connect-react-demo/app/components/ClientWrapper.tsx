"use client"

import { useEffect, useMemo, useState } from "react"
import { AppStateProvider } from "@/lib/app-state"
import { ensureDemoSession } from "@/app/actions/backendClient"
import { FrontendClientProvider } from "@pipedream/connect-react"
import {
  type PipedreamEnvironment,
  type ProjectEnvironment
} from "@pipedream/sdk/browser"
import { SDKLoggerProvider, useSDKLogger, createLoggedFrontendClient } from "@/lib/sdk-logger"
import { withAppOverride } from "@/lib/with-app-override"
import { createConnectClient } from "@/lib/connect-client"
import Demo from "./Demo"
function DemoWithLoading({ isLoading }: { isLoading: boolean }) {
  return <Demo isLoading={isLoading} />
}

const ClientProviderWithLogger = () => {
  // Wait for the session cookie before connect-react renders, so its first
  // parallel API calls do not each start a new session.
  const [hasSession, setHasSession] = useState(false)
  useEffect(() => {
    let cancelled = false
    ensureDemoSession().then(() => { if (!cancelled) setHasSession(true) })
    return () => { cancelled = true }
  }, [])
  const logger = useSDKLogger()

  const frontendHost = process.env.NEXT_PUBLIC_PIPEDREAM_FRONTEND_HOST
  const environment = process.env.NEXT_PUBLIC_PIPEDREAM_ENVIRONMENT as PipedreamEnvironment || undefined
  const projectEnvironment = process.env.NEXT_PUBLIC_PIPEDREAM_PROJECT_ENVIRONMENT as ProjectEnvironment

  const client = useMemo(() => {
    if (!hasSession) return null
    return createLoggedFrontendClient(
      withAppOverride(createConnectClient({
        ...(frontendHost && { frontendHost }),
        ...(environment && { environment }),
        ...(projectEnvironment && { projectEnvironment }),
      })),
      logger
    )
  }, [hasSession, frontendHost, environment, projectEnvironment, logger])

  if (!client) {
    return <DemoWithLoading isLoading={true} />
  }

  return (
    <FrontendClientProvider client={client}>
      <AppStateProvider>
        <DemoWithLoading isLoading={false} />
      </AppStateProvider>
    </FrontendClientProvider>
  );
}

export const ClientWrapper = () => {
  return (
    <SDKLoggerProvider>
      <ClientProviderWithLogger />
    </SDKLoggerProvider>
  );
}
