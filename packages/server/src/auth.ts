import { timingSafeEqual } from 'node:crypto'

export type GateContext = {
  allowedHosts: Set<string>
  allowedOrigins: Set<string>
  token: string
}

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a)
  const bb = Buffer.from(b)
  return ab.length === bb.length && timingSafeEqual(ab, bb)
}

export function buildAllowedHosts(port: number): Set<string> {
  return new Set([`127.0.0.1:${port}`, `localhost:${port}`, `[::1]:${port}`])
}

export function verifyLoopbackRequest(request: Request, ctx: GateContext): boolean {
  const host = request.headers.get('host')
  if (host == null || !ctx.allowedHosts.has(host)) return false

  const origin = request.headers.get('origin')
  if (origin != null && !ctx.allowedOrigins.has(origin)) return false

  const auth = request.headers.get('authorization')
  const prefix = 'Bearer '
  if (auth == null || !auth.startsWith(prefix)) return false
  return safeEqual(auth.slice(prefix.length), ctx.token)
}
