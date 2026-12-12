// The Notion REST client, the plugin's settings in `nt.storage`, and the words the plugin says.
// The plugin runs in a sandbox and reaches api.notion.com only through its declared `network` permission.
import "./notion.css";
import type { Folder, PluginOp } from "@nexttodo/plugin";

export const NOTION_VERSION = "2022-06-28";
const BASE = "https://api.notion.com/v1";

/** Which of the database's properties hold the name (title), the time (a date whose start is the task's
 * start and whose end is its due), the folder it goes into and whether it is done. */
export interface Mapping {
  title: string;
  /** A Notion date property used as a range: its start is NextTodo's start, its end is NextTodo's due. */
  time: string;
  /** A property whose text names the NextTodo folder to import the page into. */
  folder: string;
  done: string;
}

/** One property of a Notion database, as its schema names it. */
export interface PropInfo {
  name: string;
  type: string;
}

export interface DatabaseInfo {
  title: string;
  properties: PropInfo[];
}

/** One row of the database, as the page shows it. */
export interface NotionPage {
  id: string;
  url: string;
  title: string;
  /** The `start` of the mapped time property: `YYYY-MM-DD` or a full ISO datetime. Empty when unset. */
  start: string;
  /** The `end` of the mapped time property (the due): `YYYY-MM-DD` or a full ISO datetime. Empty when unset. */
  end: string;
  /** Candidate NextTodo folder names from the folder property: a multi-select may give several. */
  folders: string[];
  /** When the folder property is a relation, the related page ids to resolve into names. */
  folderRefs?: string[];
  done: boolean;
}

const TEXT = {
  zh: {
    pageTitle: "Notion 数据库",
    refresh: "刷新",
    importAll: "全部导入",
    importOne: "导入",
    open: "打开",
    imported: (n: number) => `已导入 ${n} 个事项`,
    nothingToImport: "没有需要导入的条目",
    untitled: "未命名",
    startLabel: "开始",
    endLabel: "结束",
    doneLabel: "已完成",
    notDoneLabel: "未完成",
    unconfiguredTitle: "还没有连接 Notion",
    unconfiguredSub: "在插件的设置里填写 Notion 集成令牌和数据库 ID",
    errorTitle: "连接失败",
    emptyTitle: "这个数据库还没有条目",
    count: (n: number) => `${n} 个条目`,
    loading: "正在读取…",
    // settings
    settingsTitle: "连接设置",
    tokenLabel: "集成令牌",
    tokenHint: "在 notion.so/my-integrations 创建集成后得到的 Internal Integration Token（secret_ 开头）",
    databaseLabel: "数据库 ID 或链接",
    databaseHint: "粘贴数据库页面的链接，或它的 32 位 ID",
    test: "测试连接",
    testing: "正在连接…",
    testOk: (name: string) => `连接成功：${name}`,
    testFail: (msg: string) => `连接失败：${msg}`,
    mappingTitle: "字段对应",
    titleField: "字段名字",
    timeField: "时间（开始 / 结束）",
    folderField: "文件夹",
    doneField: "是否完成",
    autoDetected: "自动识别",
    none: "不使用",
    needTokenDb: "请先填写集成令牌和数据库",
    noDateProp: "该数据库没有日期字段",
    noFolderProp: "该数据库没有可作文件夹的字段（选择、状态、文本或关联）",
    noCheckboxProp: "该数据库没有勾选（Checkbox）字段",
    shareHint: "记得在 Notion 里把这个数据库共享给该集成，否则读不到内容",
  },
  en: {
    pageTitle: "Notion Database",
    refresh: "Refresh",
    importAll: "Import all",
    importOne: "Import",
    open: "Open",
    imported: (n: number) => (n === 1 ? "Imported 1 task" : `Imported ${n} tasks`),
    nothingToImport: "Nothing to import",
    untitled: "Untitled",
    startLabel: "Start",
    endLabel: "End",
    doneLabel: "Done",
    notDoneLabel: "Not done",
    unconfiguredTitle: "Notion isn't connected yet",
    unconfiguredSub: "Set the integration token and database ID in this plugin's settings",
    errorTitle: "Couldn't connect",
    emptyTitle: "This database has no pages yet",
    count: (n: number) => (n === 1 ? "1 page" : `${n} pages`),
    loading: "Loading…",
    settingsTitle: "Connection",
    tokenLabel: "Integration token",
    tokenHint: "The Internal Integration Token (starts with secret_) from an integration at notion.so/my-integrations",
    databaseLabel: "Database ID or link",
    databaseHint: "Paste the database page link, or its 32-character ID",
    test: "Test connection",
    testing: "Connecting…",
    testOk: (name: string) => `Connected: ${name}`,
    testFail: (msg: string) => `Couldn't connect: ${msg}`,
    mappingTitle: "Fields",
    titleField: "Name",
    timeField: "Time (start / end)",
    folderField: "Folder",
    doneField: "Completed",
    autoDetected: "Auto-detected",
    none: "Not used",
    needTokenDb: "Fill in the integration token and database first",
    noDateProp: "This database has no date field",
    noFolderProp: "This database has no field usable as a folder (select, status, text or relation)",
    noCheckboxProp: "This database has no Checkbox field",
    shareHint: "Remember to share the database with this integration in Notion, or it can't read it",
  },
};

export const say = () => TEXT[nt.context.language];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The plugin's saved settings, with missing pieces as empty strings. */
export async function readConfig(): Promise<{ token: string; database: string; mapping: Mapping }> {
  const token = await nt.storage.get("token");
  const database = await nt.storage.get("database");
  const raw = await nt.storage.get("mapping");
  const m = isRecord(raw) ? raw : {};
  return {
    token: typeof token === "string" ? token : "",
    database: typeof database === "string" ? database : "",
    mapping: {
      title: typeof m.title === "string" ? m.title : "",
      // Older versions stored two separate date properties `start`/`end`; fold `start` into the single `time` range.
      time: typeof m.time === "string" && m.time ? m.time : typeof m.start === "string" ? m.start : "",
      folder: typeof m.folder === "string" ? m.folder : "",
      done: typeof m.done === "string" ? m.done : "",
    },
  };
}

export async function saveMapping(mapping: Mapping): Promise<void> {
  await nt.storage.set("mapping", { title: mapping.title, time: mapping.time, folder: mapping.folder, done: mapping.done });
}

/** Fills any unset mapping field from the database's properties, by name then by kind; set fields are kept. */
export function suggestMapping(db: DatabaseInfo, current: Mapping): Mapping {
  const next: Mapping = { ...current };
  const byName = (names: string[]) => db.properties.find((property) => names.includes(property.name));
  const byType = (types: string[]) => db.properties.find((property) => types.includes(property.type));
  if (!next.title) {
    const title = byType(["title"]);
    if (title) next.title = title.name;
  }
  if (!next.time) {
    const time = byName(["时间", "Time", "日期", "Date"]) ?? byType(["date"]);
    if (time && time.type === "date") next.time = time.name;
  }
  if (!next.folder) {
    const folder = byName(["文件夹", "Folder", "分类", "Category"]) ?? byType(["select", "multi_select", "status", "relation", "rich_text"]);
    if (folder && ["select", "multi_select", "status", "relation", "rich_text"].includes(folder.type)) next.folder = folder.name;
  }
  if (!next.done) {
    const done = byName(["Done", "完成", "是否完成", "已完成"]) ?? byType(["checkbox"]);
    if (done && done.type === "checkbox") next.done = done.name;
  }
  return next;
}

/** The folder to use from a page's candidates: the first that already exists here, else the first given. */
export function chooseFolder(candidates: string[], existing: Set<string>): string {
  for (const name of candidates) if (existing.has(folderKey(name))) return name;
  return candidates[0] ?? "";
}

/** A database's 32-character id from what the user pasted: a plain id, a dashed UUID, or a page link. */
export function parseDatabaseId(input: string): string {
  const text = input.trim();
  const dashed = text.match(/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/);
  if (dashed) return dashed[0].toLowerCase();
  const plain = text.match(/[0-9a-fA-F]{32}/);
  if (!plain) return "";
  const hex = plain[0].toLowerCase();
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

const pad2 = (n: number) => String(n).padStart(2, "0");

/** A Notion date value's local date `YYYY-MM-DD` and time `HH:MM`; a date-only value has an empty time. */
export function splitDateTime(value: string): { date: string; time: string } {
  if (!value) return { date: "", time: "" };
  if (value.length === 10) return { date: value, time: "" };
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return { date: value.slice(0, 10), time: "" };
  return {
    date: `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`,
    time: `${pad2(d.getHours())}:${pad2(d.getMinutes())}`,
  };
}

/** A Notion date value as the rows show it: `YYYY-MM-DD` or `YYYY-MM-DD HH:MM`. */
export function formatDateTime(value: string): string {
  const { date, time } = splitDateTime(value);
  if (!date) return "";
  return time ? `${date} ${time}` : date;
}

async function notionFetch<T>(path: string, token: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      "Notion-Version": NOTION_VERSION,
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
  if (!res.ok) {
    let message = `HTTP ${res.status}`;
    try {
      const body = (await res.json()) as { message?: unknown };
      if (body && typeof body.message === "string") message = body.message;
    } catch {
      // Keep the status-code message.
    }
    throw new Error(message);
  }
  return (await res.json()) as T;
}

interface RawDatabase {
  title?: Array<{ plain_text?: string }>;
  properties?: Record<string, { name?: string; type?: string }>;
}

/** The database's title and the names and types of its properties. */
export async function getDatabase(token: string, id: string): Promise<DatabaseInfo> {
  const data = await notionFetch<RawDatabase>(`/databases/${id}`, token);
  const title = (data.title ?? []).map((t) => t.plain_text ?? "").join("").trim();
  const properties = Object.entries(data.properties ?? {}).map(([key, value]) => ({
    name: value.name ?? key,
    type: value.type ?? "",
  }));
  return { title, properties };
}

interface RichText {
  plain_text?: string;
}
interface RawProperty {
  type?: string;
  title?: RichText[];
  rich_text?: RichText[];
  select?: { name?: string } | null;
  status?: { name?: string } | null;
  multi_select?: Array<{ name?: string }>;
  relation?: Array<{ id?: string }>;
  date?: { start?: string | null; end?: string | null } | null;
  checkbox?: boolean;
}
interface RawPage {
  id: string;
  url?: string;
  properties?: Record<string, RawProperty>;
}
interface RawQuery {
  results?: RawPage[];
  has_more?: boolean;
  next_cursor?: string | null;
}

const richText = (parts?: RichText[]): string => (parts ?? []).map((p) => p.plain_text ?? "").join("");

/** The folder names a property carries: a select/status/rich text/title gives one, a multi-select gives all. */
function folderNames(property: RawProperty | undefined): string[] {
  if (!property) return [];
  switch (property.type) {
    case "select":
      return property.select?.name ? [property.select.name] : [];
    case "status":
      return property.status?.name ? [property.status.name] : [];
    case "multi_select":
      return (property.multi_select ?? []).map((option) => option.name ?? "").filter(Boolean);
    case "rich_text": {
      const text = richText(property.rich_text).trim();
      return text ? [text] : [];
    }
    case "title": {
      const text = richText(property.title).trim();
      return text ? [text] : [];
    }
    default:
      return [];
  }
}

function toPage(page: RawPage, mapping: Mapping): NotionPage {
  const props = page.properties ?? {};
  let title = "";
  const titleProperty = mapping.title ? props[mapping.title] : undefined;
  if (titleProperty) title = richText(titleProperty.title) || richText(titleProperty.rich_text);
  if (!title) {
    for (const property of Object.values(props)) {
      if (property.type === "title" && property.title) {
        title = richText(property.title);
        if (title) break;
      }
    }
  }
  // The time property is a date range: its start is the task's start, its end is the task's due.
  let start = "";
  let end = "";
  const timeProperty = mapping.time ? props[mapping.time] : undefined;
  if (timeProperty?.date?.start) start = timeProperty.date.start;
  if (timeProperty?.date?.end) end = timeProperty.date.end;
  let folders: string[] = [];
  let folderRefs: string[] | undefined;
  const folderProperty = mapping.folder ? props[mapping.folder] : undefined;
  if (folderProperty) {
    if (folderProperty.type === "relation") {
      // A folder named by a relation to another database: kept as ids, resolved to names later.
      const ids = (folderProperty.relation ?? []).map((item) => item.id ?? "").filter(Boolean);
      if (ids.length > 0) folderRefs = ids;
    } else {
      folders = folderNames(folderProperty);
    }
  }
  let done = false;
  const doneProperty = mapping.done ? props[mapping.done] : undefined;
  if (doneProperty && doneProperty.type === "checkbox") done = doneProperty.checkbox === true;
  return { id: page.id, url: page.url ?? "", title, start, end, folders, folderRefs, done };
}

/** The titles of some pages by id, for a folder named by a relation. Missing or unreadable ones are left out. */
async function resolvePageTitles(token: string, ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  await Promise.all(
    ids.map(async (id) => {
      try {
        const page = await notionFetch<RawPage>(`/pages/${id}`, token);
        for (const property of Object.values(page.properties ?? {})) {
          if (property.type === "title" && property.title) {
            const title = richText(property.title);
            if (title) {
              out.set(id, title);
              break;
            }
          }
        }
      } catch {
        // Not shared with the integration, or gone: leave it out.
      }
    }),
  );
  return out;
}

/** A page of the database's rows, with a cursor for the next when there are more. */
export async function queryDatabase(
  token: string,
  id: string,
  mapping: Mapping,
  cursor?: string,
): Promise<{ pages: NotionPage[]; hasMore: boolean; nextCursor: string | null }> {
  const body: Record<string, unknown> = { page_size: 100 };
  if (cursor) body.start_cursor = cursor;
  const data = await notionFetch<RawQuery>(`/databases/${id}/query`, token, {
    method: "POST",
    body: JSON.stringify(body),
  });
  const pages = (data.results ?? []).map((page) => toPage(page, mapping));
  // A folder named by a relation: fetch the related pages' titles and use the first name found.
  const refIds = new Set<string>();
  for (const page of pages) for (const ref of page.folderRefs ?? []) refIds.add(ref);
  if (refIds.size > 0) {
    const titles = await resolvePageTitles(token, [...refIds]);
    for (const page of pages) {
      if (page.folders.length === 0 && page.folderRefs) {
        page.folders = page.folderRefs.map((ref) => titles.get(ref) ?? "").filter(Boolean);
      }
    }
  }
  return {
    pages,
    hasMore: data.has_more === true,
    nextCursor: data.next_cursor ?? null,
  };
}

/** A Notion date value for a NextTodo date and optional time: date-only stays `YYYY-MM-DD`; a time carries
 * the device's UTC offset so it round-trips back to the same local time. */
export function toNotionDate(date: string, time: string): string | null {
  if (!date) return null;
  if (!time) return date;
  const offsetMin = -new Date(`${date}T${time}:00`).getTimezoneOffset();
  const sign = offsetMin >= 0 ? "+" : "-";
  const abs = Math.abs(offsetMin);
  return `${date}T${time}:00${sign}${pad2(Math.floor(abs / 60))}:${pad2(abs % 60)}`;
}

/** Patches some of a page's properties (dates, a checkbox, ...) in Notion. */
export async function patchPageProperties(token: string, pageId: string, properties: Record<string, unknown>): Promise<void> {
  if (Object.keys(properties).length === 0) return;
  await notionFetch<unknown>(`/pages/${pageId}`, token, {
    method: "PATCH",
    body: JSON.stringify({ properties }),
  });
}


/** The `task.create` op for a Notion page: its title, start (with a reminder at the start) and due (from the
 * time range), folder and link. */
export function createTaskOp(page: NotionPage, fallbackTitle: string, id: string, folderId?: string): PluginOp {
  const op: PluginOp = { op: "task.create", id, title: page.title || fallbackTitle };
  const start = splitDateTime(page.start);
  if (start.date) {
    op.start = start.date;
    if (start.time) {
      op.start_time = start.time;
      // A start reminder at the start time: "提前 0 分钟" is "开始时", and it follows the start.
      op.start_reminders = [{ before: 0 }];
    } else {
      // A date-only start has no time; remind at the start of that day.
      op.start_reminders = [{ days: 0, time: "00:00" }];
    }
  }
  const end = splitDateTime(page.end);
  if (end.date) op.due = end.time ? { date: end.date, time: end.time } : { date: end.date };
  if (folderId) op.folder_id = folderId;
  if (page.url) op.description = page.url;
  return op;
}

/** A folder name matched the way Notion's 文件夹 values are matched: trimmed and case-insensitive. */
export function folderKey(name: string): string {
  return name.trim().toLowerCase();
}

/**
 * Plans the folders a batch of pages needs. Existing folders (matched by trimmed, case-insensitive name)
 * are reused; any folder name not found yet is created at the root. Returns the `folder.create` ops to run
 * before the tasks, and a lookup from `folderKey(name)` to the folder's id.
 */
export function planFolders(
  names: string[],
  folders: Folder[],
  newId: () => string,
): { ops: PluginOp[]; lookup: Map<string, string> } {
  const lookup = new Map<string, string>();
  for (const folder of folders) {
    const key = folderKey(folder.name);
    if (key && !lookup.has(key)) lookup.set(key, folder.id);
  }
  const ops: PluginOp[] = [];
  const created = new Set<string>();
  for (const raw of names) {
    const key = folderKey(raw);
    if (!key || lookup.has(key) || created.has(key)) continue;
    created.add(key);
    const id = newId();
    lookup.set(key, id);
    ops.push({ op: "folder.create", id, name: raw.trim() });
  }
  return { ops, lookup };
}
