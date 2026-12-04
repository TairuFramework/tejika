import { serve } from '@enkaku/server'
import { runDaemon } from '@tejika/process'

await runDaemon({
  app: 'tejika-e2e',
  serve: (transport) =>
    serve({
      requireAuth: false,
      handlers: { ping: () => 'pong' },
      transport,
    }),
})
