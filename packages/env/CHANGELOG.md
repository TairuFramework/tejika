# @tejika/env

## 0.5.4

### Patch Changes

- `readJSONFile` takes an optional `check`: a type guard, or a validator from `@sozai/schema`. A file that fails it throws an error that names the path and, for a validator, the schema path of the first broken rule. The error for a file that is not JSON names the path and has a `SyntaxError` with a fixed message as its `cause`; it holds no text of the file.

## 0.5.3

### Patch Changes

- Add `getDatabasePath` for resolving an app's local database file.

## 0.5.2

### Patch Changes

- Add `expandHome(path)` and `readJSONFile(path, { default })` for config file loading. A missing
  file returns the default; any other read or parse failure throws an error naming the path.

## 0.5.0

### Minor Changes

- Add `getLogDir` to resolve the platform log directory, with a `LOG_DIR` env override
