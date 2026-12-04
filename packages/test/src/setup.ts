import { execSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { join } from 'node:path'

export function assertBuilt(packages: Array<string>, from?: string): void {
  const require = createRequire(from ?? join(process.cwd(), 'noop.js'))
  const missing = packages.filter((pkg) => {
    try {
      require.resolve(pkg)
      return false
    } catch {
      return true
    }
  })
  if (missing.length > 0) {
    throw new Error(`Not built: ${missing.join(', ')} — run \`pnpm build\` first`)
  }
}

export function rebuild(dir: string, script = 'build:js'): void {
  execSync(`pnpm run ${script}`, { cwd: dir, stdio: 'inherit' })
}
