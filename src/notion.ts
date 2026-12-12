// The Notion REST client, the plugin's settings in `nt.storage`, and the words the plugin says.
// The plugin runs in a sandbox and reaches api.notion.com only through its declared `network` permission.
import "./notion.css";

export const NOTION_VERSION = "2022-06-28";
const BASE = "https://api.notion.com/v1";

/** Which of the database's properties hold the title, the status and the due date. Names are empty when unused. */
export interface Mapping {
  title: string;
  status: string;
  due: string;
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
  status: string;
  due: string;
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
    titleProp: "标题字段",
    statusProp: "状态字段",
    dueProp: "截止字段",
    none: "不导入",
    needTokenDb: "请先填写集成令牌和数据库",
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
    titleProp: "Title field",
    statusProp: "Status field",
    dueProp: "Due field",
    none: "Don't import",
    needTokenDb: "Fill in the integration token and database first",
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
      status: typeof m.status === "string" ? m.status : "",
      due: typeof m.due === "string" ? m.due : "",
    },
  };
}

export async function saveMapping(mapping: Mapping): Promise<void> {
  await nt.storage.set("mapping", { title: mapping.title, status: mapping.status, due: mapping.due });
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
  date?: { start?: string | null } | null;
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
  let status = "";
  const statusProperty = mapping.status ? props[mapping.status] : undefined;
  if (statusProperty) status = statusProperty.select?.name ?? statusProperty.status?.name ?? "";
  let due = "";
  const dueProperty = mapping.due ? props[mapping.due] : undefined;
  const start = dueProperty?.date?.start;
  if (start) due = start.slice(0, 10);
  return { id: page.id, url: page.url ?? "", title, status, due };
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
  return {
    pages: (data.results ?? []).map((page) => toPage(page, mapping)),
    hasMore: data.has_more === true,
    nextCursor: data.next_cursor ?? null,
  };
}
