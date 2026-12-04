import { assertBuilt } from '../src/setup.js'

export default function setup(): void {
  assertBuilt(['@tejika/env', '@tejika/process'], import.meta.url)
}
