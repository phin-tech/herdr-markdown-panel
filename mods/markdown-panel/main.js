// Markdown panel, by jlopezlira (https://github.com/jlopezlira/herdr-kanso). Apache-2.0.
// Reviews (md-review and Done), Escape and "From this terminal" by Johannes Hund (https://github.com/h0ru5),
// from his remix https://github.com/h0ru5/herdr-md-review.
// markdown-handler.sh leaves .md paths opened from outside in data/kanso-open; bin/md-review leaves
// the ones to review in data/markdown-review; watchOpens picks both up.
// doc.js and blocks.js are synced copies of kanso-panel's; edit those.
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, ScrollHandle } from "gpui-base";
import { appHome, exec, watchFolder, focused, spaces, props, closeOverlay, run, theme, home, nextCommand, shared, setShared } from "herdr";
import { MarkdownDoc, tildePath } from "./doc.js";

const ICONS = "mods/markdown-panel/icons";
const isMarkdown = (path) => /\.(md|markdown|mdx)$/i.test(path);
const folderOf = (path) => path.replace(/[\\/][^\\/]*$/, "") || "/";
const nameOf = (path) => path.split(/[\\/]/).at(-1);
const REMOTE_READ_MS = 3000;
const OPEN_DIR = "data/kanso-open", REVIEW_DIR = "data/markdown-review", WAITING_DIR = "data/markdown-review-waiting", DONE_DIR = "data/markdown-review-done";
const RECENT_MAX = 15, OPENED_MAX = 100, OPENED_KEY = "markdown-panel.opened";

// Reads and removes the paths waiting in the inbox, oldest first.
export async function takeAllOpens(dir) {
  const r = await exec("sh", ["-c", 'for f in "$1"/*.path; do [ -f "$f" ] || continue; cat "$f"; printf "\\0"; rm -f "$f"; done', "sh", dir]);
  return (r.stdout ?? "").split("\0").map((p) => p.trim()).filter((p) => p.startsWith("/"));
}
// The newest of them.
export async function takeOpens(dir) { return (await takeAllOpens(dir)).at(-1) ?? null; }

// The reviews `md-review` still waits on, as [{ id, path }]: one file per waiting process,
// named by its pid; one whose process is gone is removed.
export async function waitingReviews(dir) {
  const r = await exec("sh", ["-c", 'for f in "$1"/*.path; do [ -f "$f" ] || continue; id=$(basename "$f" .path); if kill -0 "$id" 2>/dev/null; then printf "%s\\t" "$id"; cat "$f"; printf "\\0"; else rm -f "$f"; fi; done', "sh", dir]);
  return reviewsIn(r.stdout ?? "");
}
export const reviewsIn = (out) => out.split("\0").map((l) => l.split("\t")).filter(([id, path]) => /^\d+$/.test(id ?? "") && path?.startsWith("/")).map(([id, path]) => ({ id, path: path.trim() }));

const LIST_MAX = 40, FILES_MAX = 5000;
export function markdownIn(listing) {
  return listing.split("\n").map((l) => l.trim()).filter((l) => /\.(md|markdown|mdx)$/i.test(l))
    .toSorted((a, b) => a.split("/").length - b.split("/").length || a.localeCompare(b)).slice(0, FILES_MAX);
}

// How well `query` fuzzy-matches `path`: its characters in order, not necessarily together.
// { score, hits } (the matched indexes of `path`), or null when they aren't all there.
// Runs, word starts and the file name score higher; spaces are ignored.
export function fuzzyMatch(query, path) {
  const q = query.toLowerCase().replace(/\s+/g, ""), s = path.toLowerCase();
  if (!q) return { score: 0, hits: [] };
  const nameAt = s.search(/[^\\/]*$/), hits = [];
  let at = s.length, score = 0;
  // Right to left, so a query ending in the file name is matched there and not in a folder.
  for (let i = q.length - 1, run = 0; i >= 0; i--) {
    const j = s.lastIndexOf(q[i], at - 1);
    if (j < 0) return null;
    run = j === at - 1 ? run + 1 : 0;
    score += 1 + run * 2 + (j === 0 || "/\\-_. ".includes(s[j - 1]) ? 3 : 0) + (j >= nameAt ? 2 : 0);
    hits.push(j); at = j;
  }
  return { score: score - s.length * 0.01, hits: hits.reverse() };
}
export const fuzzyScore = (query, path) => fuzzyMatch(query, path)?.score ?? null;

// Every path that matches, best first, as { path, hits }; all of them in order when there's no query.
export function rank(query, paths) {
  if (!query.trim()) return paths.map((path) => ({ path, hits: [] }));
  return paths.map((path) => ({ path, m: fuzzyMatch(query, path) })).filter((x) => x.m)
    .toSorted((a, b) => b.m.score - a.m.score).map(({ path, m }) => ({ path, hits: m.hits }));
}

// The opened ones first, newest first; the rest keep their order.
export function openedFirst(paths, opened) {
  const at = new Map(opened.map((p, i) => [p, i]));
  return paths.toSorted((a, b) => (at.get(a) ?? Infinity) - (at.get(b) ?? Infinity));
}

// `text` split into runs, each { text, hit }, around the indexes in `hits`.
export function runsOf(text, hits) {
  const on = new Set(hits), runs = [];
  for (let i = 0; i < text.length; i++) {
    const hit = on.has(i), last = runs.at(-1);
    if (last && last.hit === hit) last.text += text[i]; else runs.push({ text: text[i], hit });
  }
  return runs;
}

// The focused pane's machine (null: this one) and folder. A pane on an SSH
// machine has a folder on that machine, so its files are listed and read there.
export function placeOf(focus, list, localHome) {
  const space = list.find((s) => s.id === focus?.space);
  const on = space?.machine ?? null;
  return { on, folder: focus?.cwd || space?.folder || (on ? "" : localHome) };
}

// "From this terminal": what recent.sh printed, existing absolute Markdown paths, once each, best first.
export function recentIn(listing) {
  return [...new Set(listing.split("\n").map((l) => l.trim()).filter((l) => l.startsWith("/") && isMarkdown(l)))].slice(0, RECENT_MAX);
}

// An absolute Markdown path given as the pane's `file` prop (pane.split / tab.new {mod, props}).
export const fileFromProps = (p) => (typeof p?.file === "string" && p.file.startsWith("/") && isMarkdown(p.file) ? p.file : null);
// An hc terminal address passed as the pane's `caller` prop so the panel can message the calling agent.
export const callerFromProps = (p) => (typeof p?.caller === "string" && /^[A-Za-z0-9][A-Za-z0-9._:/-]*$/.test(p.caller) ? p.caller : null);

export default class MarkdownPanel extends View {
  init(_props, cx) {
    this.doc = null; this.files = null; this.recent = [];
    this.reviewing = []; // the reviews `md-review` waits on ({ id, path }); their files show Done
    this.caller = callerFromProps(props());
    this.notice = null;
    const { on, folder } = placeOf(focused(), spaces(), home());
    this.on = on; this.folder = folder;
    this.handle = cx.focus_handle();
    this.query = "";
    this.input = InputState.new({ placeholder: "Find a Markdown file…" });
    this.at = null; // the row chosen with the arrow keys
    this.scroll = ScrollHandle.new();
    this.input.on("change", (_e, cx) => { this.query = this.input.value(); this.at = null; cx.notify(); });
    this.typing = false; // the search box has the keyboard
    this.input.on("focus", () => { this.typing = true; });
    this.input.on("blur", () => { this.typing = false; });
    this.input.on("submit", (_e, cx) => { const m = this.matches().rows[this.chosen() ?? 0]; if (m) this.open(m.path, cx, m.on); });
    // Docked: a block of the layout (props {docked: true}), there in every tab. It follows the
    // focused pane's folder, leaves the keyboard alone and leaves files opened from outside to the window.
    this.docked = Boolean(props()?.docked);
    if (!this.docked) {
      this.input.focus();
      // A split pane is focused after init, which takes the focus back; ask again once it has.
      for (const ms of [50, 200, 600]) cx.timer.after(ms, () => { if (!this.doc && !this.typing) this.input.focus(); });
    } else {
      cx.timer.every(1000, (cx) => this.follow(cx));
      // `markdown-panel.focus` (a key, or a tab bar that has just shown the sidebar): to the search box.
      cx.spawn(async (cx) => {
        for (;;) {
          if ((await nextCommand()) !== "focus") continue;
          if (this.doc) this.back(cx); else this.input.focus();
          cx.notify();
        }
      });
    }
    // A binding, not on_key_down: a focused Textarea takes Escape first.
    cx.bind_keys(["MarkdownPanel", "MarkdownPanel > Input"].map((context) => ({ keystroke: "escape", action: "markdown_panel_escape", context })));
    // Up and down in the file list only (the search box takes them first, for its cursor), so a file's editors keep theirs.
    cx.bind_keys(["MarkdownList", "MarkdownList > Input"].flatMap((context) => [
      { keystroke: "down", action: "markdown_panel_down", context },
      { keystroke: "up", action: "markdown_panel_up", context },
    ]));
    if (!this.docked) { this.watchOpens(cx, OPEN_DIR, false); this.watchOpens(cx, REVIEW_DIR, true); }
    this.watchReviews(cx);
    this.list(cx);
    this.terminal = focused()?.terminal ?? null;
    this.findRecent(this.terminal, cx);
    const file = fileFromProps(props());
    if (file) this.open(file, cx);
  }

  // Docked: list the folder of the pane now focused. A click on the panel itself focuses no pane.
  follow(cx) {
    const f = focused();
    if (!f?.pane) return;
    const { on, folder } = placeOf(f, spaces(), home());
    if (on === this.on && folder === this.folder && f.terminal === this.terminal) return;
    const moved = on !== this.on || folder !== this.folder;
    this.on = on; this.folder = folder; this.terminal = f.terminal;
    if (moved) { this.files = null; this.list(cx); }
    this.findRecent(f.terminal, cx);
    cx.notify();
  }

  findRecent(terminal, cx) {
    if (this.on) { this.recent = []; return; }
    cx.spawn(async (cx) => {
      const r = await exec("sh", [`${appHome()}/mods/markdown-panel/recent.sh`, terminal ?? ""]).catch(() => null);
      if (this.docked && terminal !== this.terminal) return;
      this.recent = recentIn(r?.stdout ?? "");
      cx.notify();
    });
  }

  list(cx) {
    const on = this.on, asked = this.folder;
    // Docked, the focus can move on while this runs; a listing of the folder left behind is dropped.
    const stale = (folder) => this.on !== on || this.folder !== folder;
    cx.spawn(async (cx) => {
      // A machine's home when its pane told no folder: where its commands start.
      const folder = asked || (await exec("pwd", [], { on }).catch(() => null))?.stdout.trim() || "";
      if (stale(asked)) return;
      this.folder = folder;
      const where = { cwd: folder || undefined, on };
      const git = await exec("git", ["ls-files", "--", "*.md", "*.markdown", "*.mdx"], where).catch(() => null);
      const out = git?.code === 0 && git.stdout.trim() ? git.stdout
        : (await exec("find", [".", "-maxdepth", "3", "-name", "node_modules", "-prune", "-o", "-type", "f", "(", "-iname", "*.md", "-o", "-iname", "*.mdx", ")", "-print"], where).catch(() => null))?.stdout ?? "";
      if (stale(folder)) return;
      this.files = markdownIn(out.replace(/^\.\//gm, ""));
      cx.notify();
    });
  }

  watchOpens(cx, inbox, review) {
    const dir = `${appHome()}/${inbox}`;
    cx.spawn(async (cx) => {
      try {
        await exec("mkdir", ["-p", dir]);
        for (;;) {
          const paths = (await takeAllOpens(dir)).filter(isMarkdown);
          if (paths.length) this.open(paths.at(-1), cx, null, review);
          await watchFolder(dir);
        }
      } catch { /* no inbox: nothing opens from outside */ }
    });
  }

  // What waits is kept by md-review itself, so closing the window or many agents asking at once loses none.
  watchReviews(cx) {
    const dir = `${appHome()}/${WAITING_DIR}`;
    cx.spawn(async (cx) => {
      try {
        await exec("mkdir", ["-p", dir]);
        for (;;) {
          this.reviewing = await waitingReviews(dir);
          cx.notify();
          await watchFolder(dir);
        }
      } catch { /* no folder: no reviews */ }
    });
  }

  // Saves what you typed in the file shown before, then shows this one.
  // on: the machine the file is on (null: this one); paths opened from outside are here.
  // review: `md-review` waits on it. While the file shown before can't be saved (a conflict
  // to settle), a review waits for it instead of being dropped, since an agent waits on it.
  open(path, cx, on = null, review = false) {
    const before = this.doc;
    cx.spawn(async (cx) => {
      if (before && !(await before.flush())) {
        cx.notify();
        if (!review) return;
        await cx.sleep(1000);
        this.open(path, cx, on, review);
        return;
      }
      before?.release();
      this.notice = null;
      if (!on) setShared(OPENED_KEY, [path, ...this.opened().filter((p) => p !== path)].slice(0, OPENED_MAX));
      this.doc = new MarkdownDoc(path, on, (to) => { if (isMarkdown(to)) this.open(to, cx, on); }, ICONS);
      this.doc.load(cx);
      this.watch(path, cx);
      cx.notify();
    });
  }

  // Another machine's folder can't be watched from here: read it every few seconds.
  watch(path, cx) {
    const doc = this.doc, dir = folderOf(path);
    const next = () => (doc.on ? cx.sleep(REMOTE_READ_MS) : watchFolder(dir));
    cx.spawn(async (cx) => {
      try { while (this.doc === doc) { await next(); if (this.doc === doc) doc.load(cx); } } catch {}
    });
  }

  // Not `close`: herdr calls that hook when the pane's tab goes, and pane.close would hit the focused pane.
  dismiss(cx) {
    const doc = this.doc, id = props()?.overlay;
    // As a split pane there is no overlay; close the focused pane (the one just clicked).
    // Docked, hide the layout's side panel it sits in.
    const done = () => { if (id) closeOverlay(id); else if (this.docked) run("layout.hide", { id: "panel" }); else run("pane.close"); };
    if (!doc) { done(); return; }
    cx.spawn(async (cx) => {
      if (!(await doc.flush())) { cx.notify(); return; }
      doc.release(); this.doc = null;
      done();
    });
  }

  // Saves, tells `md-review` the review is finished, closes.
  done(cx) {
    const doc = this.doc;
    if (!doc) return;
    cx.spawn(async (cx) => {
      if (!(await doc.flush())) { cx.notify(); return; }
      // Every md-review waiting on this file is answered.
      const ids = this.reviewing.filter((x) => x.path === doc.path).map((x) => x.id);
      const r = await exec("sh", ["-c", 'd=$1; shift; mkdir -p "$d" && for id in "$@"; do : > "$d/$id" || exit 1; done', "sh", `${appHome()}/${DONE_DIR}`, ...ids]).catch((e) => ({ code: 1, stderr: String(e?.message ?? e) }));
      if (r.code !== 0) { this.notice = `md-review was not told: ${(r.stderr || "the marker could not be written").trim()}`; cx.notify(); return; }
      this.reviewing = this.reviewing.filter((x) => x.path !== doc.path); this.notice = null;
      // Another review still waits: show it rather than close.
      if (this.reviewing.length) this.open(this.reviewing.at(-1).path, cx, null, true); else this.dismiss(cx);
    });
  }

  // Saves the open file and tells the calling terminal (from the `caller` prop) via `hc send`.
  replyToCaller(cx) {
    const doc = this.doc, caller = this.caller;
    if (!doc || !caller) return;
    cx.spawn(async (cx) => {
      if (!(await doc.flush())) { cx.notify(); return; }
      const msg = `Markdown panel update from ${doc.path}`;
      const r = await exec("hc", ["send", caller, msg]).catch((e) => ({ code: 1, stderr: String(e?.message ?? e) }));
      if (r.code !== 0) {
        this.notice = `Could not notify ${caller}: ${(r.stderr || "hc send failed").trim()}`;
        cx.notify();
        return;
      }
      const note = `Sent to ${caller}`;
      this.notice = note;
      cx.notify();
      cx.timer.after(2500, () => { if (this.notice === note) { this.notice = null; cx.notify(); } });
    });
  }

  back(cx) {
    const doc = this.doc;
    if (!doc) return;
    cx.spawn(async (cx) => {
      if (!(await doc.flush())) { cx.notify(); return; }
      doc.release(); this.doc = null;
      this.input.focus();
      cx.notify();
    });
  }

  // Escape empties the search before it closes the panel. Docked, it never hides the sidebar:
  // it goes back from a file, then hands the keyboard back to the focused pane.
  escape(cx) {
    const doc = this.doc;
    if (doc && doc.active !== null) { doc.close(); cx.notify(); }
    else if (!doc && this.query) { this.input.set_value(""); this.query = ""; this.at = null; cx.notify(); }
    else if (!this.docked) this.dismiss(cx);
    else if (doc) this.back(cx);
    else if (focused()?.pane) run("pane.focus", { pane: focused().pane });
  }

  // Markdown opened in any copy of the panel, newest first (this machine's files).
  opened() { const o = shared(OPENED_KEY); return Array.isArray(o) ? o : []; }

  // The highlighted row: the one chosen with the arrows, else the top match while searching.
  chosen() { return this.at ?? (this.query ? 0 : null); }

  // Up and down move the highlight through the rows.
  move(by, cx) {
    const n = this.matches().rows.length;
    if (!n) return;
    const from = this.chosen();
    this.at = from === null ? (by > 0 ? 0 : n - 1) : Math.max(0, Math.min(n - 1, from + by));
    this.reveal = true;
    cx.notify();
  }

  // The rows the search keeps, by section, as { section, path (absolute), on, hits, ranked }:
  // `hits` index `ranked`, the text that was matched. `more`: folder files left out.
  matches() {
    const q = this.query, waiting = [...new Set(this.reviewing.map((x) => x.path))];
    const others = (section, paths) => rank(q, paths).slice(0, q ? LIST_MAX : paths.length)
      .map(({ path, hits }) => ({ section, path, on: null, hits, ranked: path }));
    // Scored on the path inside the folder, so the folder's own name matches nothing.
    const inFolder = this.files ?? [], at = this.folder;
    const ordered = q || this.on ? inFolder : openedFirst(inFolder.map((f) => `${at}/${f}`), this.opened()).map((p) => p.slice(at.length + 1));
    const ranked = rank(q, ordered);
    return {
      rows: [
        ...others("waiting", waiting), ...others("recent", this.recent),
        ...ranked.slice(0, LIST_MAX).map(({ path, hits }) => ({ section: "folder", path: `${at}/${path}`, on: this.on, hits, ranked: path })),
      ],
      more: Math.max(0, ranked.length - LIST_MAX),
    };
  }

  render() {
    const t = theme();
    const doc = this.doc;
    const button = (id, icon, tip, action) => div().id(id).p(4).rounded(6).cursor_pointer().text_color(t.muted).tooltip(tip)
      .hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click((_e, cx) => action(cx))
      .child(svg(`${ICONS}/${icon}.svg`).size(14));
    const reviewing = Boolean(doc) && !doc.on && this.reviewing.some((x) => x.path === doc.path);
    return v_flex().id("markdown-panel").key_context("MarkdownPanel").track_focus(this.handle)
      .on_action("markdown_panel_escape", (_e, cx) => this.escape(cx))
      .on_action("markdown_panel_down", (_e, cx) => this.move(1, cx))
      .on_action("markdown_panel_up", (_e, cx) => this.move(-1, cx))
      .size_full().min_h(0).bg(t.background).text_color(t.foreground).text_size(13)
      .on_key_down((e, cx) => {
        if (doc) { doc.key(e, cx); return; }
        // A letter typed while the box hasn't the keyboard yet (a pane just opened): into the box.
        if (!this.typing && e.key_char && !/(^|-)(cmd|ctrl|alt)-/.test(e.keystroke)) {
          this.input.focus(); this.input.replace(e.key_char);
          this.query = this.input.value(); this.at = null;
          cx.stop_propagation(); cx.notify();
          return;
        }
      })
      .child(h_flex().h(42).flex_none().px(10).gap(6).items_center().border_b(1).border_color(t.border)
        .when(Boolean(doc), (el) => el.child(button("md-back", "chevron-left", "Markdown in this folder", (cx) => this.back(cx))))
        .child(v_flex().flex_1().min_w(0).pl(doc ? 0 : 4)
          .child(div().truncate().font_semibold().child(doc ? nameOf(doc.path) : "Markdown"))
          .child(div().truncate().text_size(11).text_color(t.dim).child(tildePath(doc ? folderOf(doc.path) : this.folder, doc ? doc.on : this.on))))
        .children(doc ? doc.controls(t, "md") : [])
        .when(Boolean(doc) && !doc.editing, (el) => el.child(button("md-refresh", "refresh", "Read again", (cx) => doc.load(cx))))
        .when(Boolean(doc) && Boolean(this.caller), (el) => el.child(div().id("md-reply").flex_none().px(8).py(3).rounded(6).cursor_pointer().text_size(12)
          .bg(t.raised).border_1().border_color(t.border).tooltip(`Notify calling agent (${this.caller})`).hover((s) => s.bg(t.hover))
          .on_click((_e, cx) => this.replyToCaller(cx)).child("Reply")))
        .when(reviewing, (el) => el.child(div().id("md-done").flex_none().px(8).py(3).rounded(6).cursor_pointer().text_size(12)
          .bg(t.raised).border_1().border_color(t.border).tooltip("Review done: tell the agent").hover((s) => s.bg(t.hover))
          .on_click((_e, cx) => this.done(cx)).child("Done")))
        .child(button("md-close", "close", "Close", (cx) => this.dismiss(cx))))
      .when(Boolean(this.notice), (el) => el.child(div().flex_none().px(14).py(6).text_size(12).text_color(t.blocked).border_b(1).border_color(t.border).child(this.notice ?? "")))
      .child(doc ? doc.body(t, "md-doc") : this.listView(t));
  }

  listView(t) {
    const { rows, more } = this.matches(), chosen = this.chosen();
    // The matched letters stand out.
    const marked = (text, hits) => hits.length === 0 ? text
      : h_flex().children(runsOf(text, hits).map((r) => r.hit ? div().font_semibold().text_color(t.accent).child(r.text) : div().child(r.text)));
    const heading = (text) => div().flex_none().px(10).pt(8).pb(2).text_size(11).text_color(t.dim).child(text);
    const rowOf = (m, i) => {
      const name = nameOf(m.path), nameAt = m.ranked.length - name.length;
      const nameHits = m.hits.filter((h) => h >= nameAt).map((h) => h - nameAt);
      // Folder rows show the folder inside this one, the start of what was matched; the others their full folder.
      const sub = m.section === "folder" ? (m.ranked.includes("/") ? folderOf(m.ranked) : "") : tildePath(folderOf(m.path), null);
      const subHits = m.section === "folder" ? m.hits.filter((h) => h < nameAt - 1) : [];
      return h_flex().id(`md-${m.section}-${i}`).flex_none().h(30).px(10).gap(8).items_center().rounded(6).cursor_pointer()
        .hover((s) => s.bg(t.hover)).on_click((_e, cx) => this.open(m.path, cx, m.on))
        .when(i === chosen, (el) => el.bg(t.hover))
        .child(div().flex_none().truncate().child(marked(name, nameHits)))
        .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.dim).child(marked(sub, subHits)));
    };
    // Reviews still waiting come first, so one closed by mistake is never out of reach.
    const items = [], at = { waiting: "Waiting for your review", recent: "From this terminal" };
    let chosenItem = -1;
    const add = (section) => rows.forEach((m, i) => {
      if (m.section !== section) return;
      if (i === chosen) chosenItem = items.length;
      items.push(rowOf(m, i));
    });
    for (const section of ["waiting", "recent"]) {
      if (rows.some((m) => m.section === section)) { items.push(heading(at[section])); add(section); }
    }
    if (items.length) items.push(heading("In this folder"));
    const files = rows.filter((m) => m.section === "folder");
    const empty = this.files === null ? "Looking for Markdown…"
      : this.query ? "No Markdown file matches."
      : "No Markdown files in this folder. Cmd-click a .md path in a terminal to read it here.";
    if (!files.length) items.push(div().flex_none().px(10).py(6).text_size(12.5).text_color(t.dim).child(empty));
    add("folder");
    if (more) items.push(div().flex_none().px(10).py(6).text_size(11.5).text_color(t.dim).child(`${more} more · type to narrow`));
    // After an arrow key, scroll the highlighted row into view.
    if (this.reveal && chosenItem >= 0) this.scroll.scroll_to_item(chosenItem);
    this.reveal = false;
    return v_flex().key_context("MarkdownList").flex_1().min_h(0)
      .child(h_flex().h(32).flex_none().mx(8).mt(8).px(8).gap(8).items_center().rounded(7).border_1().border_color(t.border).bg(t.raised)
        .child(Input.new(this.input).flex_1().h_full().text_size(12.5).text_color(t.foreground)))
      .child(div().id("md-files").flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.scroll).p(6).children(items));
  }
}
