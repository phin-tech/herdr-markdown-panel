---
name: md-tab
description: Open a Herdr tab with an agent, a Markdown panel, and a shell side by side using `md-tab`. Use when asked to spin up Herdr tabs for tasks or plans, open a Markdown file beside an agent, or launch `claude`/`omp` (oh my pi) in a new Herdr tab with a model or auto-approve.
---

`md-tab` creates a 3-pane tab in the current Herdr space (agent left, Markdown panel right, shell below) via `herdr-app do tab.new` and prints the new tab ID.

```sh
md-tab [--name N] [--file /abs/file.md] [--linear ID|URL] [--agent claude|omp] [--model MODEL] [--trust] [--reply-to ADDR | --no-reply] [--task TEXT] [--folder DIR]
```

## Notes

- Pass **absolute paths** for `--file` and `--folder`.
- `--agent` defaults to `claude`; `oh-my-pi` and `"oh my pi"` normalize to `omp`.
- `--model` and `--trust` apply only to `claude` and `omp`; other agents exit `2`.
- `--linear ID|URL` renders the issue to `${TMPDIR:-/tmp}/md-tab-linear-<ID>.md` and opens it in the Markdown panel (or splits it below `--file` when both are given). It reads `corkboard show <ID> --json` first; if missing, it writes a placeholder and (for `claude`/`omp`, with or without `--task`) instructs the agent to fetch it via Linear MCP and overwrite that file (the panel watches and live-reloads it).
- When running from an agent that already has Linear MCP tools and `corkboard` lacks the issue, fetch it with Linear MCP yourself and write the Markdown to `/tmp/md-tab-linear-<ID>.md` (or pass it with `--file`) so the panel opens populated immediately.
- `--name` defaults to the lowercase issue ID when `--linear` is passed without `--name`.
- `--trust` maps to `--auto-approve` on `omp`, and `--dangerously-skip-permissions` on `claude` (skips tool prompts only; it does not pre-accept Claude's per-folder trust dialog).
- Callback to caller: when `HC_TERMINAL_ID` is set (or `--reply-to ADDR` is passed; disable with `--no-reply`), `md-tab` labels the spawned terminal (`md-tab.caller=<addr>`, `md-tab.tab=<tab>`), passes `caller` to the Markdown panel (enabling its **Reply** button to save and run `hc send <addr>`), and appends `hc send <addr> "<concise summary>"` to `--task`.
- Terminals run inside `herdr-core` (`hc`), though `md-tab` calls `herdr-app` and prints the tab ID rather than an `hc` address.
- To launch several repos/plans at once, call `md-tab` once per tab with explicit `--name`, `--file`, `--folder`, and `--task`.

Source: `bin/md-tab` (installed via symlink onto `PATH`).
