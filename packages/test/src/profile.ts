import { mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { appEnvVar } from '@tejika/env'

export type TestProfileEnv = { dir: string; env: Record<string, string> }
export type TestProfile = TestProfileEnv & AsyncDisposable

export type TestProfileOptions = {
  keys?: Array<string>
  extraEnv?: Record<string, string>
  baseDir?: string
  onDispose?: (profile: TestProfileEnv) => Promise<void> | void
}

let counter = 0

export function createTestProfile(app: string, options: TestProfileOptions = {}): TestProfile {
  const {
    keys = ['DATA_DIR', 'STATE_DIR'],
    extraEnv,
    onDispose,
    baseDir = process.platform === 'darwin' ? '/tmp' : tmpdir(),
  } = options
  const dir = join(baseDir, `${app}-it-${process.pid}-${counter++}`)
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  const env = { ...process.env } as Record<string, string>
  for (const key of keys) {
    env[appEnvVar(app, key)] = dir
  }
  Object.assign(env, extraEnv)
  return {
    dir,
    env,
    async [Symbol.asyncDispose]() {
      await onDispose?.({ dir, env })
      rmSync(dir, { recursive: true, force: true })
    },
  }
}
