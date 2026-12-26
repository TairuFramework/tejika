import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { createValidator } from '@sozai/schema'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'

import { expandHome, readJSONFile } from '../src/config-file.js'

type Config = { port: number }

function isConfig(value: unknown): value is Config {
  return typeof value === 'object' && value !== null && 'port' in value && value.port === 8080
}

const validateConfig = createValidator({
  type: 'object',
  properties: { port: { type: 'number' } },
  required: ['port'],
} as const)

describe('expandHome', () => {
  test('expands ~ and ~/ paths', () => {
    expect(expandHome('~')).toBe(homedir())
    expect(expandHome('~/a/b.json')).toBe(join(homedir(), 'a', 'b.json'))
  })

  test('leaves other paths untouched', () => {
    expect(expandHome('/abs/~/x')).toBe('/abs/~/x')
    expect(expandHome('rel/x')).toBe('rel/x')
    expect(expandHome('~user/x')).toBe('~user/x')
  })
})

describe('readJSONFile', () => {
  let dir: string
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'tejika-env-'))
  })
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  test('parses a JSON file', async () => {
    const path = join(dir, 'a.json')
    await writeFile(path, '{"a":1}')
    expect(await readJSONFile(path)).toEqual({ a: 1 })
  })

  test('returns the default on ENOENT, including a falsy one', async () => {
    expect(await readJSONFile(join(dir, 'missing.json'), { default: { x: 1 } })).toEqual({ x: 1 })
    expect(await readJSONFile(join(dir, 'missing.json'), { default: null })).toBeNull()
  })

  test('throws naming the path on ENOENT without a default', async () => {
    const path = join(dir, 'missing.json')
    await expect(readJSONFile(path)).rejects.toThrow(path)
  })

  test('throws naming the path on parse failure, even with a default', async () => {
    const path = join(dir, 'bad.json')
    await writeFile(path, '{nope')
    await expect(readJSONFile(path, { default: {} })).rejects.toThrow(path)
  })

  test('names the file, but not its text, when the file is not JSON', async () => {
    const path = join(dir, 'bad.json')
    for (const text of ['', '{"token": secret-value}']) {
      await writeFile(path, text)
      const error: unknown = await readJSONFile(path).catch((cause: unknown) => cause)
      expect(error).toMatchObject({
        message: `failed to parse JSON in ${path}`,
        cause: new SyntaxError('Invalid JSON'),
      })
    }
  })

  test('returns a file that passes the check, with fields that the check does not know', async () => {
    const path = join(dir, 'config.json')
    await writeFile(path, '{"port":8080,"theme":"dark"}')
    const config = await readJSONFile(path, { check: isConfig })
    expect(config.port).toBe(8080)
    expect(config).toEqual({ port: 8080, theme: 'dark' })
  })

  test('names the file and the field when the file fails the check', async () => {
    const path = join(dir, 'config.json')
    await writeFile(path, '{"port":"secret-value"}')
    const options = { default: { port: 1 }, check: validateConfig }
    await expect(readJSONFile(path, options)).rejects.toThrow(
      new Error(`invalid content in ${path}: #/properties/port/type`),
    )
    await expect(readJSONFile(path, { check: isConfig })).rejects.toThrow(
      new Error(`invalid content in ${path}`),
    )
  })

  test('returns the default for a missing file without checking it', async () => {
    const options = { default: { port: 1 }, check: isConfig }
    expect(await readJSONFile(join(dir, 'missing.json'), options)).toEqual({ port: 1 })
  })

  test('throws naming the path on other read failures', async () => {
    await expect(readJSONFile(dir, { default: {} })).rejects.toThrow(dir)
  })
})
