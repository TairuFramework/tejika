# tejika — hacks surfaced by the comment cleanup

This backlog records existing limitations and workarounds exposed by the whole-repo comment audit.

Line numbers point to `e11d7e3`, the commit before the comment cleanup.

## @tejika/cli

- `packages/cli/test/daemon.integration.test.ts:65` — The CLI daemon integration suite skips Windows and uses POSIX-only temporary paths despite named-pipe support. — Use platform-aware temporary profiles and endpoint assertions, then enable the suite on Windows.
- `packages/cli/test/ink.integration.test.ts:8` — The Ink PTY integration tests skip Windows because the node-pty conpty helper crashes the worker. — Resolve the conpty failure upstream and restore Windows PTY coverage.

## @tejika/log

- `packages/log/src/file-sink.ts:20` — Changing log rotation or format strands older files outside retention cleanup. — Define a safe migration and retention policy for files produced by previous sink settings.
- `packages/log/src/file-sink.ts:61` — The file-sink API erases the upstream Disposable contract because its TypeScript libraries omit Disposable. — Enable the appropriate disposable library types and expose the actual disposable sink contract.
- `packages/log/test/logtape-integration.test.ts:76` — The log integration test accepts console configuration without asserting that file records avoid console output. — Capture console output and assert file-only categories produce no console records.

## @tejika/process

- `packages/process/src/client.ts:73`, `packages/process/test/client.test.ts:101` — The connection wrapper disables the upstream timeout and supplies its own timer because upstream timeout errors lack a retryable code. — Standardise coded timeout errors in @enkaku/socket, then use its timeout directly.
- `packages/process/test/controller.test.ts:37`, `packages/process/test/controller.test.ts:90`, `packages/process/test/controller.test.ts:98`, `packages/process/test/controller.test.ts:114`, `packages/process/test/controller.test.ts:150` — Controller tests hand-roll promise settlement and iteration to avoid TS2589 recursion on Client protocol types. — Reduce the recursive Client type expansion upstream so standard promise combinators and array operations compile.

## @tejika/test

- `packages/test/src/daemon.ts:30` — Daemon wait helpers pass an empty app name to satisfy an API that only needs the explicit pid path. — Allow status lookup by pid path without a placeholder app name and update both wait helpers.
- `packages/test/src/daemon.ts:42` — The stopped-daemon helper silently returns on timeout, allowing teardown to leave a daemon running. — Report timeout explicitly and require teardown to stop or surface any remaining process.

## @tejika/ui

- `packages/ui/src/ConfirmCard.tsx:8`, `packages/ui/src/ConfirmCard.tsx:42` — ConfirmCard swallows callback failures and permanently consumes the action, leaving reporting and recovery entirely to callers. — Provide an explicit error outcome and a defined retry or terminal failure policy.
- `packages/ui/src/SelectCard.tsx:21` — SelectCard keys options by position, so reordered items with identical labels can retain the wrong selection. — Use stable item identities and test selection through reordering and duplicate labels.
