---
'@tejika/cli': minor
'@tejika/process': minor
'@tejika/server': minor
'@tejika/test': minor
---

Export `ProcessErrors` and give daemon failures shared error codes.
`DaemonAlreadyRunningError.code` is now `TJ06` and `DaemonBootError.code` is
`TJ01`. Use `reason` for the previous values or narrow by class with `instanceof`.
A daemon connect timeout now has code `TJ08` and reason `DAEMON_CONNECT_TIMEOUT`
in place of `ETIMEDOUT`. System timeouts still trigger retries.
