import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { configureSync, getLogger, resetSync } from '@logtape/logtape'
import { afterEach, beforeEach, expect, test } from 'vitest'

import { createFileLogConfig } from '../src/config.js'

const APP = 'myapp'
let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'tejika-log-integration-'))
})

afterEach(() => {
  resetSync()
  rmSync(dir, { recursive: true, force: true })
})

function jsonlFile(directory: string): string | undefined {
  const names = readdirSync(directory).filter((name) => name.endsWith('.jsonl'))
  expect(names.length).toBeLessThanOrEqual(1)
  return names[0] == null ? undefined : join(directory, names[0])
}

test('accepts a createFileLogConfig output and delivers a record to its file', () => {
  configureSync(
    createFileLogConfig({
      app: APP,
      files: [{ name: 'miss', category: [APP, 'included'], dir, format: 'jsonLines', sync: true }],
    }),
  )

  getLogger([APP, 'included']).info('unmatched intent', { intent: 'play jazz' })

  const file = jsonlFile(dir)
  expect(file).toBeDefined()
  const parsed = JSON.parse(readFileSync(file as string, 'utf8').trim()) as Record<string, unknown>
  expect(parsed.message).toBe('unmatched intent')
  expect((parsed.properties as Record<string, unknown>).intent).toBe('play jazz')
})

test('keeps a record in a different category out of the file', () => {
  configureSync(
    createFileLogConfig({
      app: APP,
      files: [{ name: 'miss', category: [APP, 'included'], dir, format: 'jsonLines', sync: true }],
    }),
  )

  getLogger([APP, 'excluded']).info('should not land')

  const file = jsonlFile(dir)
  expect(file).toBeDefined()
  expect(readFileSync(file as string, 'utf8')).toBe('')
})

test('still writes the file record to disk when console is also enabled', () => {
  const config = createFileLogConfig({
    app: APP,
    files: [{ name: 'miss', category: [APP, 'included'], dir, format: 'jsonLines', sync: true }],
    console: true,
  })
  expect(config.sinks.console).toBeDefined()
  configureSync(config)

  getLogger([APP, 'included']).info('through console too')

  const file = jsonlFile(dir)
  expect(file).toBeDefined()
  expect(readFileSync(file as string, 'utf8')).toContain('through console too')
})
