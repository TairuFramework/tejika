import { Command } from 'commander'

export type BuildProgramOptions = {
  name: string
  version: string
  commands: Array<Command>
}

export function buildProgram(opts: BuildProgramOptions): Command {
  const program = new Command()
    .name(opts.name)
    .version(opts.version, '-v, --version')
    .enablePositionalOptions()
    .showHelpAfterError()

  for (const command of opts.commands) {
    program.addCommand(command)
    command.showHelpAfterError()
  }

  return program
}
