# Codex Energy Monitor

Electron desktop widget for local Codex quota snapshots.

## Development

```cmd
npm.cmd install
npm.cmd run dev
```

For normal source startup without dev reload:

```cmd
npm.cmd start
```

## Build Portable Exe

```cmd
npm.cmd run pack
```

The portable executable is written to:

```text
release\
```

Do not commit the generated exe to the repository. Attach it to a GitHub Release when distributing to non-developers.

## Data Source

This app only scans local Codex rollout logs:

```text
%USERPROFILE%\.codex\sessions\**\rollout-*.jsonl
%USERPROFILE%\.codex\archived_sessions\*.jsonl
```

It reads the latest `token_count` event and does not read `auth.json`.
