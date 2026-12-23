# @tejika/test

## 0.6.0

### Minor Changes

- Export `ProcessErrors` and give daemon failures shared error codes.
  `DaemonAlreadyRunningError.code` is now `TJ06` and `DaemonBootError.code` is
  `TJ01`. Use `reason` for the previous values or narrow by class with `instanceof`.
  A daemon connect timeout now has code `TJ08` and reason `DAEMON_CONNECT_TIMEOUT`
  in place of `ETIMEDOUT`. System timeouts still trigger retries.

### Patch Changes

- Updated dependencies:
  - @tejika/process@0.8.0

## 0.5.1

### Patch Changes

- Updated dependencies:
  - @tejika/process@0.7.0

## 0.5.0

### Minor Changes

- Update @enkaku dependencies to 0.22 (OpenTelemetry v3)

### Patch Changes

- Updated dependencies:
  - @tejika/process@0.6.0

## 0.4.2

### Patch Changes

- Add `spawnCLI(args, options)`, returning `{ child, stdout(), stderr(), done }` so a test can
  read output while the child runs. `spawnCLI` and `runCLI` take a `timeoutMs` option: on timeout
  the child is killed with `SIGKILL` and the promise rejects with a `CLITimeoutError` that includes
  the stdout and stderr collected so far. `createTestProfile` takes a `baseDir` option and defaults
  to `/tmp` on darwin, keeping daemon unix sockets under the `sun_path` limit.

## 0.4.1

### Patch Changes

- Add package metadata (description, keywords, repository) to the published manifest

- Updated dependencies:
  - @tejika/env@0.5.0
  - @tejika/process@0.5.0
