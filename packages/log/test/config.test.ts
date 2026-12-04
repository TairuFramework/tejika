import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'

import { createFileLogConfig } from '../src/config.js'

const APP = 'myapp'
let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'tejika-log-config-'))
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

test('keys one sink per file target', () => {
  const config = createFileLogConfig({
    app: APP,
    files: [
      { name: 'miss', category: [APP, 'miss'], dir },
      { name: 'audit', category: [APP, 'audit'], dir },
    ],
  })
  expect(Object.keys(config.sinks).sort()).toEqual(['audit', 'miss'])
})

test('rejects two targets sharing a name', () => {
  expect(() =>
    createFileLogConfig({
      app: APP,
      files: [
        { name: 'miss', category: [APP, 'one'], dir },
        { name: 'miss', category: [APP, 'two'], dir },
      ],
    }),
  ).toThrow(/duplicate log file name: miss/i)
})

test('rejects a file target named console alongside the console sink', () => {
  expect(() =>
    createFileLogConfig({
      app: APP,
      files: [{ name: 'console', category: [APP, 'one'], dir }],
      console: true,
    }),
  ).toThrow(/reserved log file name: console/i)
})

test('allows a file target named console when the console is off', () => {
  const config = createFileLogConfig({
    app: APP,
    files: [{ name: 'console', category: [APP, 'one'], dir }],
  })
  expect(Object.keys(config.sinks)).toEqual(['console'])
})

test('allows file target names that collide with Object.prototype', () => {
  const config = createFileLogConfig({
    app: APP,
    files: [
      { name: 'constructor', category: [APP, 'one'], dir },
      { name: '__proto__', category: [APP, 'two'], dir },
    ],
  })
  expect(Object.keys(config.sinks).sort()).toEqual(['__proto__', 'constructor'])
})

test('rejects two targets sharing a category', () => {
  expect(() =>
    createFileLogConfig({
      app: APP,
      files: [
        { name: 'one', category: [APP, 'shared'], dir },
        { name: 'two', category: [APP, 'shared'], dir },
      ],
    }),
  ).toThrow(/duplicate log category: myapp\.shared/i)
})

test('compares categories in their normalized array form', () => {
  expect(() =>
    createFileLogConfig({
      app: APP,
      files: [
        { name: 'one', category: 'solo', dir },
        { name: 'two', category: ['solo'], dir },
      ],
    }),
  ).toThrow(/duplicate log category: solo/i)
})

test('accepts a dotted string category alongside its distinct segments', () => {
  const config = createFileLogConfig({
    app: APP,
    files: [
      { name: 'one', category: 'a.b', dir },
      { name: 'two', category: ['a', 'b'], dir },
    ],
  })
  expect(Object.keys(config.sinks).sort()).toEqual(['one', 'two'])
})

test('opens no sink when a target is rejected', () => {
  const first = join(dir, 'first')
  expect(() =>
    createFileLogConfig({
      app: APP,
      files: [
        { name: 'miss', category: [APP, 'one'], dir: first },
        { name: 'miss', category: [APP, 'two'], dir },
      ],
    }),
  ).toThrow()
  expect(existsSync(first)).toBe(false)
  expect(readdirSync(dir)).toEqual([])
})

test('overrides parent sinks on every file logger', () => {
  const config = createFileLogConfig({
    app: APP,
    files: [{ name: 'miss', category: [APP, 'miss'], dir }],
    console: true,
  })
  const fileLogger = config.loggers.find((logger) => logger.sinks?.includes('miss'))
  expect(fileLogger?.parentSinks).toBe('override')
})

test('defaults a file target to info level', () => {
  const config = createFileLogConfig({
    app: APP,
    files: [{ name: 'miss', category: [APP, 'miss'], dir }],
  })
  const fileLogger = config.loggers.find((logger) => logger.sinks?.includes('miss'))
  expect(fileLogger?.lowestLevel).toBe('info')
})

test('honors an explicit file target level', () => {
  const config = createFileLogConfig({
    app: APP,
    files: [{ name: 'miss', category: [APP, 'miss'], dir, level: 'debug' }],
  })
  const fileLogger = config.loggers.find((logger) => logger.sinks?.includes('miss'))
  expect(fileLogger?.lowestLevel).toBe('debug')
})

test('silences the meta logger when there is no console sink', () => {
  const config = createFileLogConfig({
    app: APP,
    files: [{ name: 'miss', category: [APP, 'miss'], dir }],
  })
  expect(config.sinks.console).toBeUndefined()
  const meta = config.loggers.find(
    (logger) => Array.isArray(logger.category) && logger.category[1] === 'meta',
  )
  expect(meta?.sinks).toEqual([])
  expect(config.loggers.some((logger) => logger.category.length === 0)).toBe(false)
})

test('adds a console root entry when the console is enabled', () => {
  const config = createFileLogConfig({
    app: APP,
    files: [{ name: 'miss', category: [APP, 'miss'], dir }],
    console: true,
  })
  expect(config.sinks.console).toBeDefined()
  const root = config.loggers.find((logger) => logger.category.length === 0)
  expect(root?.sinks).toEqual(['console'])
  expect(root?.lowestLevel).toBe('error')
  const meta = config.loggers.find(
    (logger) => Array.isArray(logger.category) && logger.category[1] === 'meta',
  )
  expect(meta?.sinks).toEqual([])
  expect(meta?.lowestLevel).toBe('error')
})

test('pins the meta logger even at a console level below info', () => {
  const config = createFileLogConfig({
    app: APP,
    files: [{ name: 'miss', category: [APP, 'miss'], dir }],
    console: 'debug',
  })
  expect(config.loggers.find((logger) => logger.category.length === 0)?.lowestLevel).toBe('debug')
  const meta = config.loggers.find(
    (logger) => Array.isArray(logger.category) && logger.category[1] === 'meta',
  )
  expect(meta?.lowestLevel).toBe('error')
})

test('honors an explicit console level', () => {
  const config = createFileLogConfig({
    app: APP,
    files: [{ name: 'miss', category: [APP, 'miss'], dir }],
    console: 'debug',
  })
  const root = config.loggers.find((logger) => logger.category.length === 0)
  expect(root?.lowestLevel).toBe('debug')
})
