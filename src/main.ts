// The plugin's page: the connected Notion database's rows, opened in Notion or imported as tasks.
// Importing takes only unfinished pages; opening the page also pulls Notion's start/end back into tasks.
import "./style.css";
import type { Badge, PluginOp } from "@nexttodo/plugin";
import { formatDateTime, getDatabase, queryDatabase, readConfig, saveMapping, say, splitDateTime, type DatabaseInfo, type Mapping, type NotionPage } from "./notion";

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
  mapping: { title: "", start: "", end: "", done: "" },
};
let db: DatabaseInfo | null = null;
let pages: NotionPage[] = [];
let ledger: Record<string, string> = {};
let alive = new Set<string>();
let view: View = { kind: "loading" };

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
  setHeader(db?.title || s.pageTitle, s.count(pages.length), true);
  refreshBtn.textContent = s.refresh;
  importAllBtn.textContent = s.importAll;
  importAllBtn.toggleAttribute("disabled", pages.every((page) => page.done || taskOf(page.id)));
  if (pages.length === 0) {
    listEl.replaceChildren(emptyState("circle", s.emptyTitle));
    return;
  }
  listEl.replaceChildren(...pages.map((page) => rowEl(page)));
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

/** Pulls Notion's start/end into imported tasks whose times differ, so changes made in Notion come here. */
async function syncFromNotion(collected: NotionPage[]) {
  if (!config.mapping.start && !config.mapping.end) return;
  const tasks = (await nt.data()).tasks;
  const byId = new Map(tasks.map((task) => [task.id, task] as const));
  const ops: PluginOp[] = [];
  for (const page of collected) {
    const taskId = ledger[page.id];
    if (!taskId) continue;
    const task = byId.get(taskId);
    if (!task) continue;
    const op: PluginOp = { op: "task.update", id: taskId };
    let changed = false;
    if (config.mapping.start) {
      const next = splitDateTime(page.start);
      if ((task.start ?? "") !== next.date || (task.start_time ?? "") !== next.time) {
        op.start = next.date ? next.date : null;
        op.start_time = next.date && next.time ? next.time : null;
        changed = true;
      }
    }
    if (config.mapping.end) {
      const next = splitDateTime(page.end);
      if ((task.due?.date ?? "") !== next.date || (task.due?.time ?? "") !== next.time) {
        op.due = next.date ? (next.time ? { date: next.date, time: next.time } : { date: next.date }) : null;
        changed = true;
      }
    }
    if (changed) ops.push(op);
  }
  if (ops.length > 0) await nt.apply(ops);
}

async function importPages(toImport: NotionPage[]) {
  const s = say();
  const fresh = toImport.filter((page) => !page.done && !taskOf(page.id));
  if (fresh.length === 0) {
    await nt.ui.toast(s.nothingToImport);
    return;
  }
  const ops: PluginOp[] = [];
  const created: Array<[string, string]> = [];
  for (const page of fresh) {
    const id = nt.id();
    const op: PluginOp = { op: "task.create", id, title: page.title || s.untitled };
    const start = splitDateTime(page.start);
    if (start.date) {
      op.start = start.date;
      if (start.time) op.start_time = start.time;
    }
    const end = splitDateTime(page.end);
    if (end.date) op.due = end.time ? { date: end.date, time: end.time } : { date: end.date };
    if (page.url) op.description = page.url;
    ops.push(op);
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
    if (!config.mapping.title) {
      const titleProperty = database.properties.find((property) => property.type === "title");
      if (titleProperty) {
        config.mapping = { ...config.mapping, title: titleProperty.name };
        await saveMapping(config.mapping);
      }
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
    await syncFromNotion(collected);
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
