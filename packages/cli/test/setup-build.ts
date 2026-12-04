import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { rebuild } from '@tejika/test'

const CLI_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..')

export default function setup(): void {
  rebuild(CLI_DIR)
}
