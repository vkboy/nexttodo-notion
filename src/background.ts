// Runs while NextTodo is open: when a task imported from Notion is completed here, tick its 是否完成 in Notion.
import { readConfig, setPageDone } from "./notion";

/** Task ids already written back in this frame, so a repeated event doesn't write twice. */
const handled = new Set<string>();

/** The Notion page a task came from, from the import ledger (page id -> task id). */
async function pageOf(taskId: string): Promise<string> {
  const raw = await nt.storage.get("imported");
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return "";
  for (const [pageId, id] of Object.entries(raw)) if (id === taskId) return pageId;
  return "";
}

async function onCompleted(taskId: string) {
  if (handled.has(taskId)) return;
  const config = await readConfig();
  if (!config.token || !config.mapping.done) return;
  const pageId = await pageOf(taskId);
  if (!pageId) return;
  handled.add(taskId);
  try {
    await setPageDone(config.token, pageId, config.mapping.done);
  } catch {
    handled.delete(taskId);
  }
}

nt.on("task.completed", (task) => void onCompleted(task.id));
