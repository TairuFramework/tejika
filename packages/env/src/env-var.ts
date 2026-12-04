export function appEnvVar(app: string, key: string): string {
  let slug = app.toUpperCase().replace(/[^A-Z0-9]+/g, '_')
  if (/^[0-9]/.test(slug)) {
    slug = `_${slug}`
  }
  return `${slug}_${key}`
}

export function getAppEnvVar(app: string, key: string): string | undefined {
  const value = process.env[appEnvVar(app, key)]
  if (value == null) return undefined
  const trimmed = value.trim()
  return trimmed === '' ? undefined : trimmed
}
