---
"@tejika/env": patch
---

`readJSONFile` takes an optional `check`: a type guard, or a validator from `@sozai/schema`. A file that fails it throws an error that names the path and, for a validator, the schema path of the first broken rule. The error for a file that is not JSON names the path and has a `SyntaxError` with a fixed message as its `cause`; it holds no text of the file.
