"use client"

import { useMemo } from "react"
import { AppStateProvider } from "@/lib/app-state"
import { useStableUuid } from "@/lib/stable-uuid"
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
  const [externalUserId] = useStableUuid()
  const logger = useSDKLogger()

  const frontendHost = process.env.NEXT_PUBLIC_PIPEDREAM_FRONTEND_HOST
  const environment = process.env.NEXT_PUBLIC_PIPEDREAM_ENVIRONMENT as PipedreamEnvironment || undefined
  const projectEnvironment = process.env.NEXT_PUBLIC_PIPEDREAM_PROJECT_ENVIRONMENT as ProjectEnvironment

  const client = useMemo(() => {
    if (!externalUserId) return null
    return createLoggedFrontendClient(
      withAppOverride(createConnectClient({
        ...(frontendHost && { frontendHost }),
        ...(environment && { environment }),
        ...(projectEnvironment && { projectEnvironment }),
        externalUserId,
      })),
      logger
    )
  }, [externalUserId, frontendHost, environment, projectEnvironment, logger])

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
