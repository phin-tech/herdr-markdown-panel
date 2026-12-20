# herdr-markdown-panel

A markdown viewer and editor for the [Herdr app](https://herdr.dev), forked from the
`markdown-panel` mod in [jlopezlira/herdr-kanso](https://github.com/jlopezlira/herdr-kanso).

## Changes from upstream

- **Split pane.** Opens beside a terminal as well as in the floating window. Close and Escape close the pane when there is no window.
- **Fuzzy file search.** A search box above the file list matches file names and paths by their letters in order (`rdm` finds `README.md`). Enter opens the top match and Escape clears the box.
- **Copy button** above each fenced code block. It copies the code without the fences.
- **Run in terminal button** above each fenced code block. It sends the code to the first plain shell pane of the same tab and **presses Enter**. A pane running an agent is skipped.
- **Paste in terminal button** above each fenced code block. It pastes into the first terminal pane of the same tab and does **not** press Enter.

## Screenshots

The panel beside an agent and a shell, as `bin/md-tab` lays it out. Typing `kbn` finds `kanban.md` first:

![Fuzzy search for "kbn" in the Markdown panel](docs/screenshots/search-kbn.png)

Words narrow it further. `feat note` leaves only `docs/features/notes.md`:

![Fuzzy search for "feat note"](docs/screenshots/search-feat-note.png)

Enter opens the top match:

![kanban.md opened from the search](docs/screenshots/enter-opens.png)

## Install

Tell your agent: **`add the herdr mod at github.com/phin-tech/herdr-markdown-panel, and link bin/md-tab onto my PATH`**

Or install the agent skill, which knows how to install, update and dock the panel: `npx skills add phin-tech/herdr-markdown-panel`, then ask your agent to install the Markdown panel.

Or by hand: copy `mods/markdown-panel` to `~/.config/herdr-app/mods/` and merge `keys.json` into `~/.config/herdr-app/keys.json`.

| Key | Does |
|---|---|
| `cmd-shift-m` | Floating window (press again to close) |
| `cmd-alt-m` | Split pane to the right of the focused pane |

To keep the panel in every tab, dock it in a layout as a block with `"content": { "mod": "markdown-panel", "props": { "docked": true } }`, for example as another child of `main`'s `panel-body` stack. Docked, it lists the focused pane's folder as you move between panes and tabs, its close button hides the layout's `panel` column, and it leaves files opened from outside to the floating window.

To open a file from a script, pass it as a prop: `herdr-app do pane.split --direction right --mod markdown-panel --props '{"file":"/abs/path.md"}'`. The same works for `tab.new`.

`bin/md-tab` builds a whole tab (agent, panel, shell) from the shell: `md-tab --name review --file /abs/doc.md --agent omp --model deepseek --trust --task "..."`. Link it onto your PATH.

- `--agent`: `claude` (default), `omp` (aliases: `oh-my-pi`, `"oh my pi"`), or any command.
- `--model`: passes `--model <MODEL>` to `claude` or `omp`.
- `--linear`: accepts an issue ID or Linear URL (e.g. `MLE-787`), renders it via `corkboard show --json` when cached locally, or writes a placeholder and prompts `claude`/`omp` to populate it via Linear MCP (the panel live-reloads). Opens in the Markdown panel, or below `--file` when both are passed.
- `--reply-to ADDR` / `--no-reply`: defaults to `$HC_TERMINAL_ID`. Labels the launched terminal (`md-tab.caller`, `md-tab.tab`), passes `caller` to the Markdown panel (showing a **Reply** button that saves and notifies the caller via `hc send`), and appends a `hc send <ADDR>` reporting line to `--task`.
- `--trust`: passes `--auto-approve` to `omp` or `--dangerously-skip-permissions` to `claude`.

An agent skill for `md-tab` lives at `skills/md-tab/SKILL.md`; symlink `skills/md-tab` into `~/.agents/skills/md-tab` to install it.

To open a file from outside, write its absolute path to `~/.config/herdr-app/data/kanso-open/<name>.path`, then open the panel.

## What it runs

No network calls. It runs `sh`, `find`, `git ls-files`, `pwd` and `mkdir`, and `recent.sh` reads the clipboard, the focused terminal's screen (`hc read`) and `~/.claude/sessions`. It reads and writes any Markdown file you open. `markdown-handler.sh` (macOS file association) only runs if you run it.

## License

Apache-2.0. See `LICENSE` and `NOTICE` for the upstream authors.
