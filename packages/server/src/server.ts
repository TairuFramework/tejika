import { randomBytes } from 'node:crypto'
import { ServerTransport } from '@enkaku/http-serve'
import type { ProtocolDefinition } from '@enkaku/protocol'
import { type ServerType, serve } from '@hono/node-server'
import { getPort } from '@tejika/env'
import { type Context, Hono, type Next } from 'hono'
import { cors } from 'hono/cors'

import { buildAllowedHosts, verifyLoopbackRequest } from './auth.js'

export type AuthConfig = { mode: 'custom'; verify: (req: Request) => boolean }

export type CreateLocalServerOptions = {
  app: string
  bind?: 'loopback' | 'network'
  port?: number
  allowedOrigin?: string
  auth?: AuthConfig
}

export type LocalServer = {
  app: Hono
  url: string
  token?: string
  close: () => Promise<void>
}

function closeServer(server: ServerType): () => Promise<void> {
  return () => new Promise<void>((resolve) => server.close(() => resolve()))
}

function listen(app: Hono, port: number, hostname: string): Promise<ServerType> {
  return new Promise<ServerType>((resolve, reject) => {
    const server = serve({ fetch: app.fetch, port, hostname }, () => {
      server.off('error', reject)
      server.on('error', (error) => console.error('[tejika/server] runtime error', error))
      resolve(server)
    })
    server.once('error', reject)
  })
}

export async function createLocalServer(opts: CreateLocalServerOptions): Promise<LocalServer> {
  const bind = opts.bind ?? 'loopback'
  const port = opts.port ?? (await getPort(opts.app))
  const app = new Hono()

  if (bind === 'loopback') {
    const token = randomBytes(32).toString('hex')
    const allowedHosts = buildAllowedHosts(port)
    const allowedOrigins = new Set([
      `http://127.0.0.1:${port}`,
      `http://localhost:${port}`,
      `http://[::1]:${port}`,
    ])
    const hostGate = async (ctx: Context, next: Next): Promise<Response | undefined> => {
      const host = ctx.req.raw.headers.get('host')
      if (host == null || !allowedHosts.has(host)) return ctx.text('Forbidden', 403)
      await next()
    }
    app.use('*', hostGate)
    const gate = async (ctx: Context, next: Next): Promise<Response | undefined> => {
      if (!verifyLoopbackRequest(ctx.req.raw, { allowedHosts, allowedOrigins, token })) {
        return ctx.text('Forbidden', 403)
      }
      await next()
    }
    app.use('/api', gate)
    app.use('/api/*', gate)
    const server = await listen(app, port, '127.0.0.1')
    return { app, url: `http://127.0.0.1:${port}`, token, close: closeServer(server) }
  }

  const allowedOrigin = opts.allowedOrigin ?? '*'
  const { auth } = opts
  if (auth?.mode !== 'custom' || typeof auth.verify !== 'function') {
    throw new Error(
      "createLocalServer: bind:'network' requires auth:{mode:'custom', verify}. " +
        'Network mode has no built-in authentication.',
    )
  }
  const authGate = async (ctx: Context, next: Next): Promise<Response | undefined> => {
    if (!auth.verify(ctx.req.raw)) {
      return ctx.text('Forbidden', 403)
    }
    await next()
  }
  const corsMiddleware = cors({ origin: allowedOrigin })
  app.use('/api', corsMiddleware)
  app.use('/api/*', corsMiddleware)
  app.use('/api', authGate)
  app.use('/api/*', authGate)
  const server = await listen(app, port, '0.0.0.0')
  return { app, url: `http://127.0.0.1:${port}`, close: closeServer(server) }
}

export function attachEnkakuTransport<Protocol extends ProtocolDefinition>(
  app: Hono,
  opts: { path: string; allowedOrigin?: string },
): ServerTransport<Protocol> {
  const transport = new ServerTransport<Protocol>({ allowedOrigin: opts.allowedOrigin })
  app.all(opts.path, (ctx) => transport.fetch(ctx.req.raw))
  return transport
}
