import { writeFileSync } from 'node:fs'

process.on('message', ({ action, marker }) => {
  switch (action) {
    case 'pid':
      process.send({ kind: 'reply', reply: String(process.pid) })
      break
    case 'disconnect':
      process.once('disconnect', () => writeFileSync(marker, ''))
      process.send({ kind: 'reply', reply: 'ok' }, () => process.disconnect())
      setInterval(() => {}, 1000)
      break
    case 'duplicate':
      process.send({ kind: 'ready' })
      break
    case 'invalid':
      process.send({ kind: 'reply', reply: 42 })
      break
    case 'unexpected':
      process.send({ kind: 'reply', reply: 'ok' })
      process.send({ kind: 'reply', reply: 'extra' })
      break
    default:
      process.send({ kind: 'unknown' })
  }
})
process.send({ kind: 'ready' })
