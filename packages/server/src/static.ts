import { readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { serveStatic } from '@hono/node-server/serve-static'
import type { Context, Hono } from 'hono'

export function injectToken(html: string, token: string): string {
  const safeJSON = JSON.stringify(token).replace(/[<>]/g, (c) =>
    c === '<' ? '\\u003c' : '\\u003e',
  )
  const tag = `<script>window.__APP_TOKEN__=${safeJSON}</script>`
  return html.includes('</head>') ? html.replace('</head>', () => `${tag}</head>`) : `${tag}${html}`
}

export function serveStaticSPA(app: Hono, opts: { dir: string; token: string }): void {
  const root = resolve(opts.dir)
  const indexPath = join(root, 'index.html')
  const renderIndex = async (ctx: Context): Promise<Response> =>
    ctx.html(injectToken(await readFile(indexPath, 'utf8'), opts.token))
  app.get('/', renderIndex)
  app.use('/*', serveStatic({ root }))
  app.notFound((ctx) => {
    const path = ctx.req.path
    return path === '/api' || path.startsWith('/api/')
      ? ctx.text('Not Found', 404)
      : renderIndex(ctx)
  })
}
