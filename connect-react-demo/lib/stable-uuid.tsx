import { useCallback, useEffect, useState } from "react"
import { getDemoExternalUserId, resetDemoExternalUserId } from "@/app/actions/backendClient"

// The external user ID comes from the server session (an httpOnly cookie set
// by getDemoExternalUserId), so the browser cannot pick another user's ID.
// The UI does not show it (connect-react still gets it as a prop).
export const useStableUuid = (): [string, () => void] => {
    const [id, setId] = useState<string>("")

    useEffect(() => {
      let cancelled = false
      getDemoExternalUserId().then((value) => { if (!cancelled) setId(value) })
      return () => { cancelled = true }
    }, [])

    const refresh = useCallback(() => {
      resetDemoExternalUserId().then(setId)
    }, [])

    return [id, refresh]
}
