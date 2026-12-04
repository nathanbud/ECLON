import { versionLabel } from '../version'

/**
 * What is put on the clipboard for a message the person sends to an administrator: the message, when it was shown and which build showed it.
 * The person's own name is left out; they send it themselves.
 */
export function messageForAdmin(text: string, heading?: string, now = new Date()): string {
  const body = text.replace(/\n{3,}/g, '\n\n').trim()
  const when = now.toLocaleString('en-PH', { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
  return `${heading ? `${heading}\n` : ''}${body}\n\n(${when}, ${versionLabel})`
}

/** Puts text on the clipboard; true when it worked. Falls back to a hidden text area where the clipboard API is not allowed. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    try {
      const area = document.createElement('textarea')
      area.value = text
      area.setAttribute('readonly', '')
      area.style.position = 'fixed'
      area.style.opacity = '0'
      document.body.appendChild(area)
      area.select()
      const ok = document.execCommand('copy')
      area.remove()
      return ok
    } catch {
      return false
    }
  }
}
