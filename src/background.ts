// Runs while NextTodo is open, keeping things in sync with the Notion database:
// - Pull (now and every couple of minutes): unfinished pages not yet imported become tasks (with start/due);
//   an imported task's start/due follows its Notion page when it is changed there.
// - Push: editing a task's start/due here writes it to Notion; completing a task ticks Notion's checkbox.
import type { Badge, PluginOp, Task } from "@nexttodo/plugin";
import { chooseFolder, createTaskOp, folderKey, getDatabase, patchPageProperties, planFolders, queryDatabase, readConfig, saveMapping, say, splitDateTime, suggestMapping, toNotionDate, type Mapping, type NotionPage } from "./notion";

const INTERVAL = 120_000;

type Times = { start: string; startTime: string; due: string; dueTime: string };
const EMPTY: Times = { start: "", startTime: "", due: "", dueTime: "" };
/** What each task's times were last seen as here, to notice the ones the user changed. */
const seen = new Map<string, Times>();
/** Task ids whose completion was already written back in this frame. */
const completed = new Set<string>();
let syncing = false;
/** Once per session, fill in a missing folder/time mapping from the database's own properties. */
let mappingFetched = false;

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

/** The update op that brings a task's start/due in line with its Notion page's time range, or null when they already match. */
function pullTimes(task: Task, page: NotionPage, mapping: Mapping): PluginOp | null {
  if (!mapping.time) return null;
  const op: PluginOp = { op: "task.update", id: task.id };
  let changed = false;
  const start = splitDateTime(page.start);
  if ((task.start ?? "") !== start.date || (task.start_time ?? "") !== start.time) {
    op.start = start.date ? start.date : null;
    op.start_time = start.date && start.time ? start.time : null;
    changed = true;
  }
  const end = splitDateTime(page.end);
  if ((task.due?.date ?? "") !== end.date || (task.due?.time ?? "") !== end.time) {
    op.due = end.date ? (end.time ? { date: end.date, time: end.time } : { date: end.date }) : null;
    changed = true;
  }
  return changed ? op : null;
}

/** Imports new unfinished pages as tasks and updates imported tasks whose start/due changed in Notion. */
async function pull() {
  if (syncing) return;
  syncing = true;
  try {
    let config = await readConfig();
    if (!config.token || !config.database) return;
    // Older installs saved no folder (and maybe no single `time`) mapping; fill it from the database schema once.
    if ((!config.mapping.time || !config.mapping.folder) && !mappingFetched) {
      try {
        const db = await getDatabase(config.token, config.database);
        mappingFetched = true;
        const suggested = suggestMapping(db, config.mapping);
        if (JSON.stringify(suggested) !== JSON.stringify(config.mapping)) {
          await saveMapping(suggested);
          config = { ...config, mapping: suggested };
        }
      } catch {
        // Retry on the next tick.
      }
    }
    const pages: NotionPage[] = [];
    let cursor: string | undefined;
    for (let i = 0; i < 10; i++) {
      const result = await queryDatabase(config.token, config.database, config.mapping, cursor);
      pages.push(...result.pages);
      if (!result.hasMore || !result.nextCursor) break;
      cursor = result.nextCursor;
    }
    const data = await nt.data();
    const byId = new Map(data.tasks.map((task) => [task.id, task] as const));
    const ledger = await readLedger();
    const nextLedger: Record<string, string> = { ...ledger };
    const existingFolders = new Set(data.folders.map((folder) => folderKey(folder.name)));

    const updates: PluginOp[] = [];
    const toCreate: NotionPage[] = [];
    // Imported tasks still sitting at the root, to adopt into the Notion folder once it is known.
    const toRefile: Array<{ task: Task; candidates: string[] }> = [];
    for (const page of pages) {
      const existing = ledger[page.id];
      if (existing) {
        const task = byId.get(existing);
        if (!task) continue;
        const op = pullTimes(task, page, config.mapping);
        if (op) updates.push(op);
        if (config.mapping.folder && task.folder_id == null) toRefile.push({ task, candidates: page.folders });
      } else if (!page.done) {
        toCreate.push(page);
      }
    }
    if (updates.length === 0 && toCreate.length === 0 && toRefile.length === 0) return;

    // Decide each item's target folder, then create any missing folders before the tasks reference them.
    const folderOfPage = new Map<string, string>();
    const folderOfTask = new Map<string, string>();
    const names: string[] = [];
    for (const page of toCreate) {
      const chosen = chooseFolder(page.folders, existingFolders);
      folderOfPage.set(page.id, chosen);
      if (chosen.trim()) names.push(chosen);
    }
    for (const item of toRefile) {
      const chosen = chooseFolder(item.candidates, existingFolders);
      folderOfTask.set(item.task.id, chosen);
      if (chosen.trim()) names.push(chosen);
    }
    const { ops: folderOps, lookup } = planFolders(names, data.folders, () => nt.id());
    const folderIdFor = (chosen: string): string | undefined =>
      chosen.trim() ? lookup.get(folderKey(chosen)) : undefined;

    const creates: PluginOp[] = [];
    const created: Array<[string, string]> = [];
    for (const page of toCreate) {
      const id = nt.id();
      creates.push(createTaskOp(page, say().untitled, id, folderIdFor(folderOfPage.get(page.id) ?? "")));
      nextLedger[page.id] = id;
      created.push([page.id, id]);
    }
    // Adopt already-imported root tasks into their Notion folder (only when they have none, so manual moves stick).
    for (const item of toRefile) {
      const folderId = folderIdFor(folderOfTask.get(item.task.id) ?? "");
      if (folderId) updates.push({ op: "task.update", id: item.task.id, folder_id: folderId });
    }

    if (folderOps.length > 0) await nt.apply(folderOps);
    if (updates.length > 0 || creates.length > 0) await nt.apply([...updates, ...creates]);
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
  if (!config.token || !config.mapping.time) return;
  const pageId = await pageIdFor(task.id);
  if (!pageId) return;
  // The time property is one date range: its start is the task's start, its end is the task's due.
  const start = now.start ? toNotionDate(now.start, now.startTime) : null;
  const end = now.due ? toNotionDate(now.due, now.dueTime) : null;
  // A Notion date range needs a start; with only a due, write it as a single date.
  const date = start ? { start, ...(end ? { end } : {}) } : end ? { start: end } : null;
  try {
    await patchPageProperties(config.token, pageId, { [config.mapping.time]: { date } });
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
