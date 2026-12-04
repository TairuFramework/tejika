import { buildProgram } from '../../src/index.js'

const program = buildProgram({ name: 'demo', version: '9.9.9', commands: [] })
await program.parseAsync()
