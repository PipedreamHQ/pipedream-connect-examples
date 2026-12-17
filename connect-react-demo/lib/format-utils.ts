// The browser sends only a placeholder external user ID, but some responses
// echo the session's real ID (`demo-<uuid>`), for example the `externalId` of
// each account in accounts.list. Mask it in the SDK debugger and terminal.
const DEMO_EXTERNAL_USER_ID = /demo-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi

export const maskDemoExternalUserIds = (value: string): string =>
  value.replace(DEMO_EXTERNAL_USER_ID, "<session user>")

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
      // Remove quotes from keys for cleaner display
      return `${innerSpaces}${key}: ${formatPayload(value, indent + 1)}`
    }).join(',\n')

    return `{\n${items}\n${spaces}}`
  }
  
  return String(obj)
}