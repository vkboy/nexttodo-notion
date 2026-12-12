// Runs while NextTodo is open, keeping things in sync with the Notion database:
// - Pull (now and every couple of minutes): unfinished pages not yet imported become tasks (with start/due);
//   an imported task's start/due follows its Notion page when it is changed there.
// - Push: editing a task's start/due here writes it to Notion; completing a task ticks Notion's checkbox.
import type { Badge, PluginOp, Task } from "@nexttodo/plugin";
import { createTaskOp, patchPageProperties, queryDatabase, readConfig, say, splitDateTime, toNotionDate, type Mapping, type NotionPage } from "./notion";

const INTERVAL = 120_000;

type Times = { start: string; startTime: string; due: string; dueTime: string };
const EMPTY: Times = { start: "", startTime: "", due: "", dueTime: "" };
/** What each task's times were last seen as here, to notice the ones the user changed. */
const seen = new Map<string, Times>();
/** Task ids whose completion was already written back in this frame. */
const completed = new Set<string>();
let syncing = false;

function timesOf(task: Task): Times {
  return {
    start: task.start ?? "",
    startTime: task.start_time ?? "",
    due: task.due?.date ?? "",
    dueTime: task.due?.time ?? "",
  };
}

function timesFromPage(page: NotionPage): Times {
  const start = splitDateTime(page.start);
  const end = splitDateTime(page.end);
  return { start: start.date, startTime: start.time, due: end.date, dueTime: end.time };
}

async function readLedger(): Promise<Record<string, string>> {
  const raw = await nt.storage.get("imported");
  const out: Record<string, string> = {};
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    for (const [key, value] of Object.entries(raw)) if (typeof value === "string") out[key] = value;
  }
  return out;
}

async function pageIdFor(taskId: string): Promise<string> {
  const ledger = await readLedger();
  for (const [pageId, id] of Object.entries(ledger)) if (id === taskId) return pageId;
  return "";
}

async function initSeen() {
  for (const task of (await nt.data()).tasks) seen.set(task.id, timesOf(task));
}

/** The update op that brings a task's start/due in line with its Notion page, or null when they already match. */
function pullTimes(task: Task, page: NotionPage, mapping: Mapping): PluginOp | null {
  const op: PluginOp = { op: "task.update", id: task.id };
  let changed = false;
  if (mapping.start) {
    const next = splitDateTime(page.start);
    if ((task.start ?? "") !== next.date || (task.start_time ?? "") !== next.time) {
      op.start = next.date ? next.date : null;
      op.start_time = next.date && next.time ? next.time : null;
      changed = true;
    }
  }
  if (mapping.end) {
    const next = splitDateTime(page.end);
    if ((task.due?.date ?? "") !== next.date || (task.due?.time ?? "") !== next.time) {
      op.due = next.date ? (next.time ? { date: next.date, time: next.time } : { date: next.date }) : null;
      changed = true;
    }
  }
  return changed ? op : null;
}

/** Imports new unfinished pages as tasks and updates imported tasks whose start/due changed in Notion. */
async function pull() {
  if (syncing) return;
  syncing = true;
  try {
    const config = await readConfig();
    if (!config.token || !config.database) return;
    const pages: NotionPage[] = [];
    let cursor: string | undefined;
    for (let i = 0; i < 10; i++) {
      const result = await queryDatabase(config.token, config.database, config.mapping, cursor);
      pages.push(...result.pages);
      if (!result.hasMore || !result.nextCursor) break;
      cursor = result.nextCursor;
    }
    const ledger = await readLedger();
    const byId = new Map((await nt.data()).tasks.map((task) => [task.id, task] as const));
    const ops: PluginOp[] = [];
    const nextLedger: Record<string, string> = { ...ledger };
    const created: Array<[string, string]> = [];
    for (const page of pages) {
      const existing = ledger[page.id];
      if (!page.done && !existing) {
        const id = nt.id();
        ops.push(createTaskOp(page, say().untitled, id));
        nextLedger[page.id] = id;
        created.push([page.id, id]);
      } else if (existing) {
        const task = byId.get(existing);
        if (!task) continue;
        const op = pullTimes(task, page, config.mapping);
        if (op) ops.push(op);
      }
    }
    if (ops.length === 0) return;
    await nt.apply(ops);
    if (created.length > 0) {
      await nt.storage.set("imported", nextLedger);
      const badges: Record<string, Badge> = {};
      for (const [, taskId] of created) badges[taskId] = { text: "Notion", color: "neutral" };
      await nt.badges.set(badges);
      for (const [pageId, taskId] of created) {
        const page = pages.find((p) => p.id === pageId);
        if (page) seen.set(taskId, timesFromPage(page));
      }
    }
  } catch {
    // Retry on the next tick.
  } finally {
    syncing = false;
  }
}

/** The user changed a task's start or due here: write those to its Notion page. */
async function onUpdated(task: Task) {
  const now = timesOf(task);
  const was = seen.get(task.id) ?? EMPTY;
  seen.set(task.id, now);
  const startChanged = now.start !== was.start || now.startTime !== was.startTime;
  const dueChanged = now.due !== was.due || now.dueTime !== was.dueTime;
  if (!startChanged && !dueChanged) return;
  const config = await readConfig();
  if (!config.token) return;
  const pageId = await pageIdFor(task.id);
  if (!pageId) return;
  const properties: Record<string, unknown> = {};
  if (startChanged && config.mapping.start) {
    properties[config.mapping.start] = { date: now.start ? { start: toNotionDate(now.start, now.startTime) } : null };
  }
  if (dueChanged && config.mapping.end) {
    properties[config.mapping.end] = { date: now.due ? { start: toNotionDate(now.due, now.dueTime) } : null };
  }
  try {
    await patchPageProperties(config.token, pageId, properties);
  } catch {
    // Left in `seen` so it won't loop; a later edit retries.
  }
}

/** The task was completed here: tick its Notion page's 是否完成 checkbox. */
async function onCompleted(task: Task) {
  seen.set(task.id, timesOf(task));
  if (completed.has(task.id)) return;
  const config = await readConfig();
  if (!config.token || !config.mapping.done) return;
  const pageId = await pageIdFor(task.id);
  if (!pageId) return;
  completed.add(task.id);
  try {
    await patchPageProperties(config.token, pageId, { [config.mapping.done]: { checkbox: true } });
  } catch {
    completed.delete(task.id);
  }
}

nt.on("task.updated", (task) => void onUpdated(task));
nt.on("task.completed", (task) => void onCompleted(task));
void initSeen();
void pull();
setInterval(() => void pull(), INTERVAL);
