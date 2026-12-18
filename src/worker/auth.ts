import { eq, isNull, and } from 'drizzle-orm'
import { HTTPException } from 'hono/http-exception'
import { users } from './db/schema'
import type { Ctx } from './env'

// Identity comes from Cloudflare Access: it signs in the user (Google) and
// sends a signed JWT with every request it lets through. We verify that JWT
// (RS256, against the team's published keys) and look the user up by email.

type Jwk = JsonWebKey & { kid: string }
let keyCache: { team: string; at: number; keys: Map<string, CryptoKey> } | null = null

async function accessKeys(team: string, kid: string) {
  const fresh = keyCache && keyCache.team === team && Date.now() - keyCache.at < 60 * 60_000
  if (fresh && keyCache!.keys.has(kid)) return keyCache!.keys
  const res = await fetch(`https://${team}.cloudflareaccess.com/cdn-cgi/access/certs`)
  if (!res.ok) throw new HTTPException(503, { message: 'could not load Access keys' })
  const { keys } = (await res.json()) as { keys: Jwk[] }
  const map = new Map<string, CryptoKey>()
  for (const k of keys)
    map.set(k.kid, await crypto.subtle.importKey('jwk', k, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']))
  keyCache = { team, at: Date.now(), keys: map }
  return map
}

const b64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (ch) => ch.charCodeAt(0))
const json = (s: string) => JSON.parse(new TextDecoder().decode(b64url(s)))

/**
 * The signed-in email, or a 401.
 * Prefers the platform's `ctx.access` identity. Cloudflare doesn't pass that to
 * Workers with static assets (like this one) yet, so usually it falls back to
 * verifying the Access JWT header ourselves.
 */
export async function accessEmail(c: Ctx): Promise<string> {
  let access: { aud: string; getIdentity(): Promise<{ email?: string } | undefined> } | undefined
  try {
    access = (c.executionCtx as { access?: typeof access }).access
  } catch {
    // no execution context (tests)
  }
  if (access && c.env.ACCESS_AUD && access.aud === c.env.ACCESS_AUD) {
    const email = (await access.getIdentity())?.email
    if (email) return email.toLowerCase()
  }
  return jwtEmail(c)
}

/** Verified email from the Access JWT header, or a 401. */
async function jwtEmail(c: Ctx): Promise<string> {
  const team = c.env.ACCESS_TEAM
  const aud = c.env.ACCESS_AUD
  if (!team || !aud) throw new HTTPException(500, { message: 'auth not configured (ACCESS_TEAM / ACCESS_AUD)' })
  const token = c.req.header('cf-access-jwt-assertion')
  const unauth = (why: string) => new HTTPException(401, { message: `not signed in (${why})` })
  if (!token) throw unauth('no Access token')
  const parts = token.split('.')
  if (parts.length !== 3) throw unauth('malformed token')
  const [h, p, sig] = parts
  const header = json(h) as { alg: string; kid: string }
  if (header.alg !== 'RS256') throw unauth('bad algorithm')
  const key = (await accessKeys(team, header.kid)).get(header.kid)
  if (!key) throw unauth('unknown key')
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64url(sig), new TextEncoder().encode(`${h}.${p}`))
  if (!ok) throw unauth('bad signature')
  const claims = json(p) as { aud: string | string[]; iss: string; exp: number; nbf?: number; email?: string }
  const now = Date.now() / 1000
  if (!(Array.isArray(claims.aud) ? claims.aud : [claims.aud]).includes(aud)) throw unauth('wrong audience')
  if (claims.iss !== `https://${team}.cloudflareaccess.com`) throw unauth('wrong issuer')
  if (claims.exp < now - 30 || (claims.nbf && claims.nbf > now + 30)) throw unauth('expired')
  if (!claims.email) throw unauth('no email (service tokens are not users)')
  return claims.email.toLowerCase()
}

/**
 * The user for this email, created on first sign-in.
 * The very first sign-in claims user 1 (the data from before auth, and admin);
 * after that, new emails get fresh, empty accounts.
 */
export async function userForEmail(c: Ctx, email: string): Promise<number> {
  const db = c.get('db')
  const [found] = await db.select({ id: users.id }).from(users).where(eq(users.email, email))
  if (found) return found.id
  const [claimed] = await db
    .update(users)
    .set({ email })
    .where(and(eq(users.id, 1), isNull(users.email)))
    .returning({ id: users.id })
  if (claimed) return claimed.id
  const [created] = await db
    .insert(users)
    .values({ email, name: email.split('@')[0] })
    .onConflictDoNothing()
    .returning({ id: users.id })
  if (created) return created.id
  const [again] = await db.select({ id: users.id }).from(users).where(eq(users.email, email)) // lost a race
  return again.id
}
