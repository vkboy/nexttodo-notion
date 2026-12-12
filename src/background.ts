// Runs while NextTodo is open: keeps an imported task's start time and due date in sync with its Notion
// page, and ticks the page's 是否完成 checkbox when the task is completed here.
import type { Task } from "@nexttodo/plugin";
import { patchPageProperties, readConfig, toNotionDate } from "./notion";

type Times = { start: string; startTime: string; due: string; dueTime: string };
const EMPTY: Times = { start: "", startTime: "", due: "", dueTime: "" };
/** What each task's times were last seen as here, to notice the ones the user changed. */
const seen = new Map<string, Times>();
/** Task ids whose completion was already written back in this frame. */
const completed = new Set<string>();

function timesOf(task: Task): Times {
  return {
    start: task.start ?? "",
    startTime: task.start_time ?? "",
    due: task.due?.date ?? "",
    dueTime: task.due?.time ?? "",
  };
}

/** The Notion page a task came from, from the import ledger (page id -> task id). */
async function pageIdOf(taskId: string): Promise<string> {
  const raw = await nt.storage.get("imported");
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return "";
  for (const [pageId, id] of Object.entries(raw)) if (id === taskId) return pageId;
  return "";
}

async function initSeen() {
  for (const task of (await nt.data()).tasks) seen.set(task.id, timesOf(task));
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
  const pageId = await pageIdOf(task.id);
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
  const pageId = await pageIdOf(task.id);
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
