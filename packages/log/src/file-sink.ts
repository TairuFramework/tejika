import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { getFileSink, getTimeRotatingFileSink } from '@logtape/file'
import { getJsonLinesFormatter, type Sink } from '@logtape/logtape'
import { getLogDir } from '@tejika/env'

export type FileSinkFormat = 'text' | 'jsonLines'
export type FileSinkRotation = 'daily' | 'hourly' | false

export type FileSinkOptions = {
  app: string
  name: string
  dir?: string
  format?: FileSinkFormat
  rotate?: FileSinkRotation
  retentionDays?: number
  sync?: boolean
}

const DAY_MS = 24 * 60 * 60 * 1000

const STAMP_RE = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}))?$/

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

function stampDate(date: Date, rotate: 'daily' | 'hourly'): string {
  const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
  return rotate === 'daily' ? day : `${day}T${pad(date.getHours())}`
}

function parseStamp(stamp: string): Date | null {
  const match = STAMP_RE.exec(stamp)
  if (match == null) return null
  const [, year, month, day, hour] = match
  return new Date(Number(year), Number(month) - 1, Number(day), hour == null ? 0 : Number(hour))
}

export function createFileSink(options: FileSinkOptions): Sink {
  const {
    app,
    name,
    dir = getLogDir(app),
    format = 'text',
    rotate = 'daily',
    retentionDays = 30,
    sync = false,
  } = options
  mkdirSync(dir, { recursive: true, mode: 0o700 })

  const extension = format === 'jsonLines' ? 'jsonl' : 'log'
  const formatter = format === 'jsonLines' ? getJsonLinesFormatter() : undefined
  const bufferSize = sync ? 0 : undefined

  if (rotate === false) {
    return getFileSink(join(dir, `${name}.${extension}`), { formatter, bufferSize })
  }

  return getTimeRotatingFileSink({
    directory: dir,
    interval: rotate,
    filename: (date) => `${name}-${stampDate(date, rotate)}.${extension}`,
    parseFilename: (filename) => {
      const prefix = `${name}-`
      const suffix = `.${extension}`
      if (!filename.startsWith(prefix) || !filename.endsWith(suffix)) return null
      return parseStamp(filename.slice(prefix.length, filename.length - suffix.length))
    },
    maxAgeMs: retentionDays * DAY_MS,
    formatter,
    bufferSize,
  })
}
