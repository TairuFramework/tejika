import { type Config, getConsoleSink, type LogLevel, type Sink } from '@logtape/logtape'

import { createFileSink, type FileSinkOptions } from './file-sink.js'

export type FileLogTarget = Omit<FileSinkOptions, 'app'> & {
  category: string | Array<string>
  level?: LogLevel
}

export type FileLogConfigOptions = {
  app: string
  files: Array<FileLogTarget>
  console?: boolean | LogLevel
}

type FileLogConfig = Config<string, string>

export function createFileLogConfig(options: FileLogConfigOptions): FileLogConfig {
  const consoleLevel = options.console === true ? 'error' : options.console
  const withConsole = consoleLevel != null && consoleLevel !== false

  const names = new Set<string>()
  const categories = new Set<string>()
  for (const file of options.files) {
    if (names.has(file.name)) {
      throw new Error(`Duplicate log file name: ${file.name}`)
    }
    if (withConsole && file.name === 'console') {
      throw new Error('Reserved log file name: console')
    }
    names.add(file.name)
    const normalized = Array.isArray(file.category) ? file.category : [file.category]
    const categoryKey = JSON.stringify(normalized)
    if (categories.has(categoryKey)) {
      throw new Error(`Duplicate log category: ${normalized.join('.')}`)
    }
    categories.add(categoryKey)
  }

  const sinks: Record<string, Sink> = Object.create(null)
  const loggers: FileLogConfig['loggers'] = []

  for (const file of options.files) {
    sinks[file.name] = createFileSink({ ...file, app: options.app })
    loggers.push({
      category: file.category,
      lowestLevel: file.level ?? 'info',
      sinks: [file.name],
      parentSinks: 'override',
    })
  }

  if (withConsole) {
    sinks.console = getConsoleSink()
    loggers.push(
      {
        category: [],
        lowestLevel: consoleLevel,
        sinks: ['console'],
      },
      { category: ['logtape', 'meta'], lowestLevel: 'error', sinks: [] },
    )
  } else {
    loggers.push({ category: ['logtape', 'meta'], lowestLevel: 'error', sinks: [] })
  }

  return { sinks, loggers }
}
