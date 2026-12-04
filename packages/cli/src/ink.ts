import { type RenderOptions, render } from 'ink'
import type { ReactElement } from 'react'

export async function runInk(element: ReactElement, options: RenderOptions = {}): Promise<void> {
  const app = render(element, options)
  await app.waitUntilExit()
}

export function renderStatic(element: ReactElement): void {
  const { unmount } = render(element)
  unmount()
}
