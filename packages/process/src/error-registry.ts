import { defineErrors } from '@sozai/error'

export const ProcessErrors = defineErrors('TJ', {
  DAEMON_ALREADY_RUNNING: 'conflict',
  DAEMON_BOOT_FAILED: 'internal',
  DAEMON_CONNECT_TIMEOUT: 'unavailable',
})
