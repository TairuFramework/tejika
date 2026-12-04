import { getPIDPath, getPort, getSocketPath, parsePort, resolvePort } from '@tejika/env'
import { type Command, InvalidArgumentError, Option } from 'commander'

export type WithSocketPathOptions = {
  name?: string
}

export function withSocketPath(
  cmd: Command,
  app: string,
  opts: WithSocketPathOptions = {},
): Command {
  cmd.option('-s, --socket-path <path>', 'unix socket path')
  cmd.hook('preAction', (thisCmd) => {
    if (thisCmd.opts().socketPath == null) {
      thisCmd.setOptionValue('socketPath', getSocketPath(app, opts.name))
    }
  })
  return cmd
}

function parsePortArg(value: string): number {
  try {
    return parsePort(value)
  } catch {
    // biome-ignore lint/style/useErrorCause: no cause in CommanderError
    throw new InvalidArgumentError('Expected an integer between 1 and 65535.')
  }
}

export type WithPortOptions = {
  default?: number
  exact?: boolean
  host?: string
}

export function withPort(cmd: Command, app: string, opts: WithPortOptions = {}): Command {
  const { default: defaultPort, exact, host } = opts
  if (exact && defaultPort == null) {
    throw new Error('withPort requires a `default` port when `exact` is set')
  }
  if (defaultPort != null) {
    parsePort(String(defaultPort), 'default')
  }
  cmd.option('-p, --port <port>', 'port number', parsePortArg)
  if (exact && defaultPort != null) {
    cmd.hook('preAction', (thisCmd) => {
      if (thisCmd.opts().port == null) {
        thisCmd.setOptionValue('port', resolvePort(app, defaultPort))
      }
    })
  } else {
    cmd.hook('preAction', async (thisCmd) => {
      if (thisCmd.opts().port == null) {
        thisCmd.setOptionValue('port', await getPort(app, { default: defaultPort, host }))
      }
    })
  }
  return cmd
}

export const DEFAULT_LOG_LEVELS: ReadonlyArray<string> = Object.freeze([
  'trace',
  'debug',
  'info',
  'warning',
  'error',
  'fatal',
])

export type WithLogLevelOptions = {
  levels?: Array<string>
  default?: string
}

export function withLogLevel(cmd: Command, opts: WithLogLevelOptions = {}): Command {
  const levels = opts.levels ?? DEFAULT_LOG_LEVELS
  const defaultLevel = opts.default ?? 'warning'
  if (!levels.includes(defaultLevel)) {
    throw new Error(
      opts.default == null
        ? `withLogLevel: the built-in default \`${defaultLevel}\` is not in the supplied levels (${levels.join(', ')}) — pass an explicit \`default\`.`
        : `withLogLevel default \`${defaultLevel}\` is not one of the allowed levels: ${levels.join(', ')}`,
    )
  }
  const option = new Option('-l, --log-level <level>', 'log level')
    .choices(levels)
    .default(defaultLevel)
  return cmd.addOption(option)
}

export function withPIDPath(cmd: Command, app: string): Command {
  cmd.option('--pid-path <path>', 'daemon pid file path')
  cmd.hook('preAction', (thisCmd) => {
    if (thisCmd.opts().pidPath == null) {
      thisCmd.setOptionValue('pidPath', getPIDPath(app))
    }
  })
  return cmd
}
