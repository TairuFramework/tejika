# @tejika/cli

## 0.7.0

### Minor Changes

- Export `ProcessErrors` and give daemon failures shared error codes.
  `DaemonAlreadyRunningError.code` is now `TJ06` and `DaemonBootError.code` is
  `TJ01`. Use `reason` for the previous values or narrow by class with `instanceof`.
  A daemon connect timeout now has code `TJ08` and reason `DAEMON_CONNECT_TIMEOUT`
  in place of `ETIMEDOUT`. System timeouts still trigger retries.

### Patch Changes

- Updated dependencies:
  - @tejika/process@0.8.0

## 0.6.1

### Patch Changes

- Updated dependencies:
  - @tejika/process@0.7.0

## 0.6.0

### Minor Changes

- Update @enkaku dependencies to 0.22 (OpenTelemetry v3)

### Patch Changes

- Updated dependencies:
  - @tejika/process@0.6.0

## 0.4.2

### Patch Changes

- `@tejika/cli`: add `withCommandSignal`, `addJSONOption`, `printJSON`, `printNDJSON`,
  `parseJSONArg`, `fail`, `renderTable` and `withPIDPath`, plus `createDaemonCommand({ app, entry })`,
  a generic `daemon start|stop|status|restart|logs` group over `@tejika/process`. All subcommands
  honor a custom `--pid-path`. `@tejika/cli` now depends on `@tejika/process` and `@tejika/log`.

  `@tejika/log`: add `followLog(path, { signal })`.

  `@tejika/ui`: add `ExitOnAbort` and `InterruptOnCtrlC`.

## 0.4.1

### Patch Changes

- Add package metadata (description, keywords, repository) to the published manifest

- Updated dependencies:
  - @tejika/env@0.5.0
