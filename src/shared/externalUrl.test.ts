import { describe, it } from 'node:test'
import { strictEqual } from 'node:assert/strict'
import { safeExternalUrl, sameDocument } from './externalUrl.ts'

describe('safeExternalUrl', () => {
  it('opens web pages and an email draft', () => {
    strictEqual(safeExternalUrl('https://doi.org/10.1000/xyz'), 'https://doi.org/10.1000/xyz')
    strictEqual(safeExternalUrl('HTTP://example.org/a b'), 'http://example.org/a%20b')
    strictEqual(safeExternalUrl('mailto:help@jointracely.com?subject=Tracely%20problem'), 'mailto:help@jointracely.com?subject=Tracely%20problem')
  })

  it('refuses every scheme that can start a program on Windows', () => {
    for (const bad of [
      'file:///C:/Windows/System32/calc.exe',
      'ms-msdt:/id PCWDiagnostic',
      'search-ms:query=x&crumb=location:\\\\attacker\\share',
      'javascript:alert(1)',
      'data:text/html,<b>x</b>',
      'vbscript:msgbox(1)',
      'ms-settings:',
      '\\\\attacker\\share\\x.exe',
      'C:\\Windows\\notepad.exe'
    ]) {
      strictEqual(safeExternalUrl(bad), null, bad)
    }
  })

  it('refuses what is not an address', () => {
    for (const bad of ['', 'not a url', 'https://', null, undefined, 42, 'https://' + 'a'.repeat(9000)]) {
      strictEqual(safeExternalUrl(bad), null, String(bad).slice(0, 30))
    }
  })
})

describe('sameDocument', () => {
  it('lets the app reload or route within its own page', () => {
    strictEqual(sameDocument('file:///C:/app/out/renderer/index.html', 'file:///C:/app/out/renderer/index.html#/settings'), true)
    strictEqual(sameDocument('http://localhost:5173/', 'http://localhost:5173/?x=1'), true)
  })

  it('stops every navigation away from it', () => {
    strictEqual(sameDocument('file:///C:/app/out/renderer/index.html', 'https://evil.example/index.html'), false)
    strictEqual(sameDocument('file:///C:/app/out/renderer/index.html', 'file:///C:/Users/x/Downloads/page.html'), false)
    strictEqual(sameDocument('http://localhost:5173/', 'http://localhost:5174/'), false)
    strictEqual(sameDocument('about:blank', 'not a url'), false)
  })
})
