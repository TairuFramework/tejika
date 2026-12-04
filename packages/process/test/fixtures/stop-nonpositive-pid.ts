import { writeFileSync } from 'node:fs'

import { stopDaemon } from '../../src/stop.js'

const [pidPath, socketPath] = process.argv.slice(2)
if (pidPath == null || socketPath == null) {
  throw new Error('usage: stop-nonpositive-pid.ts <pidPath> <socketPath>')
}

writeFileSync(
  pidPath,
  JSON.stringify({ pid: 0, socketPath, startedAt: Date.now(), ready: false }),
  'utf8',
)

const result = await stopDaemon({ app: 'tejika-test', pidPath })
console.log(JSON.stringify(result))
