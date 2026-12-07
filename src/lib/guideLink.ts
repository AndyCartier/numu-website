import { createHash, createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'

// Opaque authenticated links expire after 30 days; email is encrypted, not URL-readable.
export const GUIDE_LINK_SECONDS = 30 * 24 * 60 * 60
function key() {
  const secret = process.env.GROW_LINK_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY
  return secret && secret.length >= 32 ? createHash('sha256').update(`numu-guide:v2:${secret}`).digest() : null
}
export function createGuideToken(email: string, now = Date.now()): string | null {
  const secret = key()
  if (!secret || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', secret, iv)
  cipher.setAAD(Buffer.from('numu-guide:v2'))
  const body = Buffer.concat([cipher.update(JSON.stringify({ email, expires: Math.floor(now / 1000) + GUIDE_LINK_SECONDS })), cipher.final()])
  return `v2.${Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url')}`
}
export function readGuideToken(token: string, now = Date.now()): string | null {
  const secret = key()
  if (!secret || typeof token !== 'string' || token.length > 700 || !/^v2\.[A-Za-z0-9_-]+$/.test(token)) return null
  try {
    const bytes = Buffer.from(token.slice(3), 'base64url')
    if (bytes.length < 29) return null
    const decipher = createDecipheriv('aes-256-gcm', secret, bytes.subarray(0, 12))
    decipher.setAAD(Buffer.from('numu-guide:v2'))
    decipher.setAuthTag(bytes.subarray(12, 28))
    const data = JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8'))
    const remaining = data.expires - Math.floor(now / 1000)
    return Number.isInteger(data.expires) && remaining > 0 && remaining <= GUIDE_LINK_SECONDS && typeof data.email === 'string' && data.email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email) ? data.email : null
  } catch { return null }
}
