# pty - PEEK to ATTACH keeps the socket read-only

On one client socket, a valid `ATTACH` after `PEEK` installs a new requested
geometry and starts a new screen synchronization, but the server continues to
treat the client as read-only.

## Reproduction

```bash
npm run repro
```

The script checks out the exact affected commit in a temporary directory,
installs its locked dependencies, and builds it before running the assertion.

## Expected

`ATTACH` replaces the socket's `PEEK` role: the client is writable, participates
in shared geometry, and its `DATA` reaches the child process.

## Actual

The client remains counted as read-only, does not constrain geometry, and its
`DATA` and `RESIZE` packets are ignored.

## Versions

- `@compoundingtech/pty`: `d5fabc3917407aeb937a012bd97679c303e18033`
- Runtime: Node.js 22
- OS: Linux (the socket-state bug is platform-independent)

## Related issue

To be filed after the reproduction is verified.
