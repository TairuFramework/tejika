# @tejika/server

## 0.7.1

### Patch Changes

- Move to the current Enkaku and Hozon releases, so that an installation has only one copy of each.

## 0.7.0

### Minor Changes

- Export `ProcessErrors` and give daemon failures shared error codes.
  `DaemonAlreadyRunningError.code` is now `TJ06` and `DaemonBootError.code` is
  `TJ01`. Use `reason` for the previous values or narrow by class with `instanceof`.
  A daemon connect timeout now has code `TJ08` and reason `DAEMON_CONNECT_TIMEOUT`
  in place of `ETIMEDOUT`. System timeouts still trigger retries.

## 0.6.2

### Patch Changes

- Move to Hono 5.

## 0.6.1

### Patch Changes

- Move to the Enkaku releases using kokuin 0.9. Identities with classical X25519 agreement keys are no longer supported - use X-Wing.

## 0.6.0

### Minor Changes

- Move to enkaku 0.23 and `@hozon/node-sqlite` 0.3. Enkaku 0.23 brings kokuin 0.7, so a host using `@tejika/process` or `@tejika/server` must move its own enkaku packages to 0.23 too.

## 0.5.0

### Minor Changes

- Update @enkaku dependencies to 0.22 (OpenTelemetry v3)

## 0.4.2

### Patch Changes

- Update @logtape and @enkaku dependencies

## 0.4.1

### Patch Changes

- Add package metadata (description, keywords, repository) to the published manifest

- Updated dependencies:
  - @tejika/env@0.5.0
