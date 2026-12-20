import { shell, type BrowserWindow } from 'electron'
import { safeExternalUrl, sameDocument } from '@shared/externalUrl'

/**
 * A Tracely window only ever shows Tracely's own page (security review,
 * 2026-12-20). Every window gets the preload bridge, so a web page loaded
 * into one, from a link clicked or a script's `location = …`, would get the
 * app's own controls: export, delete everything, the settings. A navigation
 * that leaves the page it loaded is stopped; a web or email link goes to the
 * writer's browser instead (`safeExternalUrl`), and anything else nowhere.
 * Main's own `loadURL`/`loadFile` don't pass through here.
 */
export function guardNavigation(win: BrowserWindow): void {
  win.webContents.on('will-navigate', (event, url) => {
    if (sameDocument(win.webContents.getURL(), url)) return
    event.preventDefault()
    const safe = safeExternalUrl(url)
    if (safe) void shell.openExternal(safe)
  })
  // No new windows either; the main window's handler opens web links outside.
  win.webContents.setWindowOpenHandler((details) => {
    const safe = safeExternalUrl(details.url)
    if (safe) void shell.openExternal(safe)
    return { action: 'deny' }
  })
}
