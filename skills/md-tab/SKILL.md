---
name: md-tab
description: Open a Herdr tab with an agent, a Markdown panel, and a shell side by side using `md-tab`. Use when asked to spin up Herdr tabs for tasks or plans, open a Markdown file beside an agent, or launch `claude`/`omp` (oh my pi) in a new Herdr tab with a model or auto-approve.
---

`md-tab` creates a 3-pane tab in the current Herdr space (agent left, Markdown panel right, shell below) via `herdr-app do tab.new` and prints the new tab ID.

```sh
md-tab [--name N] [--file /abs/file.md] [--agent claude|omp] [--model MODEL] [--trust] [--task TEXT] [--folder DIR]
```

## Notes

- Pass **absolute paths** for `--file` and `--folder`.
- `--agent` defaults to `claude`; `oh-my-pi` and `"oh my pi"` normalize to `omp`.
- `--model` and `--trust` apply only to `claude` and `omp`; other agents exit `2`.
- `--trust` maps to `--auto-approve` on `omp`, and `--dangerously-skip-permissions` on `claude` (skips tool prompts only; it does not pre-accept Claude's per-folder trust dialog).
- Terminals run inside `herdr-core` (`hc`), though `md-tab` calls `herdr-app` and prints the tab ID rather than an `hc` address.
- To launch several repos/plans at once, call `md-tab` once per tab with explicit `--name`, `--file`, `--folder`, and `--task`.

Source: `bin/md-tab` (installed via symlink onto `PATH`).
