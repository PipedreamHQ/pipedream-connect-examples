"use client"

import { useState, useEffect, useCallback, useContext } from "react"
import type { Account } from "@pipedream/sdk"
import { listAccounts } from "@/app/actions/backendClient"
import { SDKLoggerContext } from "@/lib/sdk-logger"

type Opts = {
  app?: string
  oauthAppId?: string
  enabled?: boolean
}

export function useServerAccounts({ app, oauthAppId, enabled = true }: Opts) {
  const [accounts, setAccounts] = useState<Account[]>([])
  const [isLoading, setIsLoading] = useState(false)
  const logger = useContext(SDKLoggerContext) // undefined outside SDKLoggerProvider — that's fine

  const refetch = useCallback(async () => {
    if (!enabled) return
    setIsLoading(true)

    const request = { ...(app && { app }), ...(oauthAppId && { oauthAppId }) }
    const startTime = Date.now()
    const callId = logger?.addCall({ method: "accounts.list", timestamp: new Date(), request, status: "pending" })

    const result = await listAccounts(request)

    if (result.error) {
      setAccounts([])
      if (callId) logger?.updateCall(callId, {
        error: { message: result.error.message },
        status: "error",
        duration: Date.now() - startTime,
      })
    } else {
      setAccounts(result.data)
      if (callId) logger?.updateCall(callId, { response: result.data, status: "success", duration: Date.now() - startTime })
    }

    setIsLoading(false)
  }, [app, oauthAppId, enabled, logger])

  useEffect(() => { refetch() }, [refetch])

  return { accounts, isLoading, refetch }
}
