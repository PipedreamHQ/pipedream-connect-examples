// The server owns the session's external user ID (`demo-<uuid>`). The SDK
// debugger shows request and response payloads, so mask the ID there: by key
// (any value), by the `external_user_id` query param, and by the
// `demo-<uuid>` pattern (anywhere in a string).
const DEMO_EXTERNAL_USER_ID = /demo-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi

const EXTERNAL_USER_ID_KEYS = new Set(["externalUserId", "external_user_id"])
const SESSION_USER_LABEL = "<session user>"

const EXTERNAL_USER_ID_QUERY_PARAM = /([?&]external_user_id=)[^&#\s"]*/g

export const maskDemoExternalUserIds = (value: string): string =>
  value
    .replace(DEMO_EXTERNAL_USER_ID, SESSION_USER_LABEL)
    .replace(EXTERNAL_USER_ID_QUERY_PARAM, `$1${SESSION_USER_LABEL}`)

/**
 * Custom formatter that displays objects without quotes for cleaner readability in SDK debugger
 */
export const formatPayload = (obj: any, indent = 0): string => {
  if (obj === null) return 'null'
  if (obj === undefined) return 'undefined'
  
  const spaces = ' '.repeat(indent * 2)
  const innerSpaces = ' '.repeat((indent + 1) * 2)
  
  if (typeof obj === 'string') {
    // Return string with quotes
    return `"${maskDemoExternalUserIds(obj)}"`
  }
  
  if (typeof obj === 'number' || typeof obj === 'boolean') {
    return String(obj)
  }

  // Handle Date objects
  if (obj instanceof Date) {
    return `"${obj.toISOString()}"`
  }

  if (Array.isArray(obj)) {
    if (obj.length === 0) return '[]'
    const items = obj.map(item => 
      innerSpaces + formatPayload(item, indent + 1)
    ).join(',\n')
    return `[\n${items}\n${spaces}]`
  }
  
  if (typeof obj === 'object') {
    const entries = Object.entries(obj)
      // Filter out function properties to avoid displaying garbled bundled code
      .filter(([, value]) => typeof value !== 'function')
    if (entries.length === 0) return '{}'

    const items = entries.map(([key, value]) => {
      const formattedValue = EXTERNAL_USER_ID_KEYS.has(key) && typeof value === 'string'
        ? `"${SESSION_USER_LABEL}"`
        : formatPayload(value, indent + 1)
      // Remove quotes from keys for cleaner display
      return `${innerSpaces}${key}: ${formattedValue}`
    }).join(',\n')

    return `{\n${items}\n${spaces}}`
  }
  
  return String(obj)
}