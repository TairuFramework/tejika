import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { type Check, checkInput } from '@sozai/json'

export function expandHome(path: string): string {
  if (path === '~') {
    return homedir()
  }
  if (path.startsWith('~/') || path.startsWith('~\\')) {
    return join(homedir(), path.slice(2))
  }
  return path
}

export type ReadJSONFileOptions<T> = {
  default?: T
  check?: Check<T>
}

export async function readJSONFile<T = unknown>(
  path: string,
  options: ReadJSONFileOptions<T> = {},
): Promise<T> {
  let content: string
  try {
    content = await readFile(path, 'utf8')
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code === 'ENOENT' && 'default' in options) {
      return options.default as T
    }
    throw new Error(`failed to read ${path}: ${(cause as Error).message}`, { cause })
  }
  let value: unknown
  try {
    value = JSON.parse(content)
  } catch {
    // biome-ignore lint/style/useErrorCause: The message of the parser quotes the file.
    throw new Error(`failed to parse JSON in ${path}`, { cause: new SyntaxError('Invalid JSON') })
  }
  if (options.check === undefined) {
    // kigu-allow unchecked-input: published signature, a caller without a check gets the type it names
    return value as T
  }
  const checked = checkInput(value, options.check)
  if (checked.ok) return checked.value
  const { schemaPath } = checked.error.data
  throw new Error(
    schemaPath === undefined
      ? `invalid content in ${path}`
      : `invalid content in ${path}: ${schemaPath}`,
    { cause: checked.error },
  )
}
