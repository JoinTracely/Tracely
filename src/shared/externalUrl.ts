/**
 * What the desktop may hand to the system to open (security review,
 * 2026-12-20). `shell.openExternal` passes any address to Windows, and a
 * `file:`, `ms-msdt:`, `search-ms:` or other registered scheme there can start
 * a program. Source links come from web searches, so a page could choose one.
 * Only web pages and an email draft are opened; anything else is refused.
 */
export const EXTERNAL_URL_SCHEMES: readonly string[] = ['http:', 'https:', 'mailto:']

/** The address as the system should open it, or null when it must not be opened. */
export function safeExternalUrl(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > 8192) return null
  let url: URL
  try {
    url = new URL(raw.trim())
  } catch {
    return null
  }
  if (!EXTERNAL_URL_SCHEMES.includes(url.protocol)) return null
  if ((url.protocol === 'http:' || url.protocol === 'https:') && !url.hostname) return null
  return url.href
}

/** The same page (scheme, host and path) with another query or hash: a reload or the app's own routing. */
export function sameDocument(current: string, next: string): boolean {
  try {
    const a = new URL(current)
    const b = new URL(next)
    return a.protocol === b.protocol && a.host === b.host && a.pathname === b.pathname
  } catch {
    return false
  }
}
