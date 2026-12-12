// The plugin's page: the connected Notion database's rows. Unfinished pages are imported as tasks by the
// plugin's background; finished ones are folded away below.
import "./style.css";
import type { Badge, PluginOp } from "@nexttodo/plugin";
import { chooseFolder, createTaskOp, folderKey, formatDateTime, getDatabase, planFolders, queryDatabase, readConfig, saveMapping, say, suggestMapping, type DatabaseInfo, type Mapping, type NotionPage } from "./notion";

const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;

const titleEl = $("#title");
const subtitleEl = $("#subtitle");
const listEl = $("#list");
const refreshBtn = $("#refresh");
const importAllBtn = $("#import-all");

type View =
  | { kind: "unconfigured" }
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "list" };

let config: { token: string; database: string; mapping: Mapping } = {
  token: "",
  database: "",
  mapping: { title: "", time: "", folder: "", done: "" },
};
let db: DatabaseInfo | null = null;
let pages: NotionPage[] = [];
let ledger: Record<string, string> = {};
let alive = new Set<string>();
let view: View = { kind: "loading" };
let showDone = false;

/** The plugin's import ledger: Notion page id -> the NextTodo task id it became. */
async function readLedger(): Promise<Record<string, string>> {
  const raw = await nt.storage.get("imported");
  const out: Record<string, string> = {};
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    for (const [key, value] of Object.entries(raw)) if (typeof value === "string") out[key] = value;
  }
  return out;
}

/** The task this page became, if the task still exists. */
function taskOf(pageId: string): string | null {
  const taskId = ledger[pageId];
  return taskId && alive.has(taskId) ? taskId : null;
}

function emptyState(icon: string, title: string, sub?: string): HTMLElement {
  const el = document.createElement("nt-empty");
  el.setAttribute("icon", icon);
  el.textContent = title;
  if (sub) {
    const span = document.createElement("span");
    span.slot = "sub";
    span.textContent = sub;
    el.append(span);
  }
  return el;
}

function setHeader(title: string, subtitle: string, showActions: boolean) {
  titleEl.textContent = title;
  subtitleEl.textContent = subtitle;
  refreshBtn.hidden = !showActions;
  importAllBtn.hidden = !showActions;
}

/** Draws from the state already in hand, for a change of language or theme too, without asking Notion again. */
function render() {
  const s = say();
  if (view.kind === "unconfigured") {
    setHeader(s.pageTitle, "", false);
    listEl.replaceChildren(emptyState("book-open", s.unconfiguredTitle, s.unconfiguredSub));
    return;
  }
  if (view.kind === "loading") {
    setHeader(s.pageTitle, s.loading, false);
    listEl.replaceChildren();
    return;
  }
  if (view.kind === "error") {
    setHeader(s.pageTitle, "", false);
    listEl.replaceChildren(emptyState("triangle-alert", s.errorTitle, view.message));
    return;
  }
  const unfinished = pages.filter((page) => !page.done);
  const finished = pages.filter((page) => page.done);
  setHeader(db?.title || s.pageTitle, s.count(unfinished.length), true);
  refreshBtn.textContent = s.refresh;
  importAllBtn.textContent = s.importAll;
  importAllBtn.toggleAttribute("disabled", unfinished.every((page) => taskOf(page.id)));
  if (pages.length === 0) {
    listEl.replaceChildren(emptyState("circle", s.emptyTitle));
    return;
  }
  const rows: HTMLElement[] = unfinished.map((page) => rowEl(page));
  if (finished.length > 0) {
    const toggle = document.createElement("nt-row");
    toggle.setAttribute("clickable", "");
    toggle.setAttribute("chevron", "");
    toggle.textContent = `${s.doneLabel} (${finished.length})`;
    toggle.addEventListener("click", () => {
      showDone = !showDone;
      render();
    });
    rows.push(toggle);
    if (showDone) for (const page of finished) rows.push(rowEl(page));
  }
  listEl.replaceChildren(...rows);
}

function rowEl(page: NotionPage): HTMLElement {
  const s = say();
  const el = document.createElement("nt-row");
  el.append(document.createTextNode(page.title || s.untitled));
  const parts: string[] = [];
  if (page.start) parts.push(`${s.startLabel} ${formatDateTime(page.start)}`);
  if (page.end) parts.push(`${s.endLabel} ${formatDateTime(page.end)}`);
  parts.push(page.done ? s.doneLabel : s.notDoneLabel);
  const span = document.createElement("span");
  span.slot = "sub";
  span.textContent = parts.join(" · ");
  el.append(span);

  const taskId = taskOf(page.id);
  const end = document.createElement("div");
  end.slot = "end";
  const button = document.createElement("nt-button");
  if (taskId) {
    button.setAttribute("variant", "text");
    button.textContent = s.open;
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      void nt.ui.open(taskId);
    });
  } else if (page.done) {
    button.setAttribute("variant", "text");
    button.setAttribute("disabled", "");
    button.textContent = s.doneLabel;
    button.addEventListener("click", (event) => event.stopPropagation());
  } else {
    button.setAttribute("variant", "tonal");
    button.textContent = s.importOne;
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      void importPages([page]);
    });
  }
  end.append(button);
  el.append(end);
  if (page.url) {
    el.setAttribute("clickable", "");
    el.addEventListener("click", () => void nt.ui.openUrl(page.url));
  }
  return el;
}

async function importPages(toImport: NotionPage[]) {
  const s = say();
  const fresh = toImport.filter((page) => !page.done && !taskOf(page.id));
  if (fresh.length === 0) {
    await nt.ui.toast(s.nothingToImport);
    return;
  }
  // Pages may name folders that don't exist here yet; plan to create them first, then the tasks.
  const data = await nt.data();
  const existingFolders = new Set(data.folders.map((folder) => folderKey(folder.name)));
  const folderOfPage = new Map<string, string>();
  const names: string[] = [];
  for (const page of fresh) {
    const chosen = chooseFolder(page.folders, existingFolders);
    folderOfPage.set(page.id, chosen);
    if (chosen.trim()) names.push(chosen);
  }
  const { ops: folderOps, lookup } = planFolders(names, data.folders, () => nt.id());
  // Create the folders first, so the tasks' folder ids always point at folders that already exist.
  if (folderOps.length > 0) await nt.apply(folderOps);
  const ops: PluginOp[] = [];
  const created: Array<[string, string]> = [];
  for (const page of fresh) {
    const id = nt.id();
    const chosen = folderOfPage.get(page.id) ?? "";
    const folderId = chosen.trim() ? lookup.get(folderKey(chosen)) : undefined;
    ops.push(createTaskOp(page, s.untitled, id, folderId));
    created.push([page.id, id]);
  }
  await nt.apply(ops);
  for (const [pageId, taskId] of created) ledger[pageId] = taskId;
  await nt.storage.set("imported", { ...ledger });
  const badges: Record<string, Badge> = {};
  for (const [, taskId] of created) badges[taskId] = { text: "Notion", color: "neutral" };
  await nt.badges.set(badges);
  for (const [, taskId] of created) alive.add(taskId);
  await nt.ui.toast(s.imported(created.length));
  render();
}

async function load() {
  config = await readConfig();
  ledger = await readLedger();
  if (!config.token || !config.database) {
    db = null;
    view = { kind: "unconfigured" };
    render();
    return;
  }
  view = { kind: "loading" };
  render();
  try {
    const database = await getDatabase(config.token, config.database);
    db = database;
    // Fill any unfilled fields (title/time/folder/done) from the schema so folders and dates import correctly.
    const suggested = suggestMapping(database, config.mapping);
    if (JSON.stringify(suggested) !== JSON.stringify(config.mapping)) {
      config.mapping = suggested;
      await saveMapping(config.mapping);
    }
    const collected: NotionPage[] = [];
    let cursor: string | undefined;
    for (let i = 0; i < 10; i++) {
      const result = await queryDatabase(config.token, config.database, config.mapping, cursor);
      collected.push(...result.pages);
      if (!result.hasMore || !result.nextCursor) break;
      cursor = result.nextCursor;
    }
    pages = collected;
    alive = new Set((await nt.data()).tasks.map((task) => task.id));
    view = { kind: "list" };
    render();
  } catch (error) {
    db = null;
    view = { kind: "error", message: error instanceof Error ? error.message : String(error) };
    render();
  }
}

async function refreshAlive() {
  if (view.kind !== "list") return;
  ledger = await readLedger();
  alive = new Set((await nt.data()).tasks.map((task) => task.id));
  render();
}

refreshBtn.addEventListener("click", () => void load());
importAllBtn.addEventListener("click", () => void importPages(pages));
nt.on("data", () => void refreshAlive());
nt.on("context", () => {
  if (view.kind !== "loading") render();
});
void load();
