# Notion Database

Connect a database from Notion: **unfinished** pages are auto-imported as NextTodo tasks — the **Time** column's start/end become the task's **start / due**, and the **Folder** column (**single-select**) picks the folder it goes into. A task's **start/due** syncs with Notion **both ways automatically**, and completion is written back to Notion. The page shows only unfinished pages, with finished ones **collapsed** below.

## Using it with Notion

### 1. Required fields

| Purpose | Field (example) | Type | Note |
|---|---|---|---|
| Name / title | `Name` | Title | The task's title |
| Time | `时间` (Time) | Date (a start–end range recommended) | start → task start; end → due |
| Folder | `文件夹` (Folder) | **Select (single)** | value should be a NextTodo folder name (e.g. 学习/生活/技术/工作/计划) |
| Completed | `Done` | Checkbox | written on completion; optional |
| Note (optional) | `备注` | Text | content only, not mapped |

> **Folder must be a single-select.** One task belongs to one folder. Multi-select is no longer recognised; a legacy multi-select is read as its first value.

### 2. Single-select setup

1. In Notion, set the 「Folder」 property to **Select (single)** and its options to your folder names (学习/计划/生活/工作/技术).
2. Open "Settings → Plugins → Notion Database", enter the integration token and database link, click "Test connection"; under "Fields" confirm **Time / Folder / Completed** (most are auto-detected and saved).
3. Prepare NextTodo folders with the same names (or leave them out — the plugin creates a folder when the Folder value has no match).

### 3. Import & sync rules

- Only **unfinished** pages are imported, and **only once** (a ledger prevents duplicates).
- **Folder**: matched by name to a NextTodo folder; matched → filed there, missing → created. One folder per task.
- **Time**: the start/end of `时间` sync **both ways** with the task's start/due; editing either side writes back the same time range.
- **Reminder**: a start with a time → remind at the start; date-only → remind at 00:00 on the start day.
- Tasks imported earlier but still at the **root** are **refiled** into their Folder (only root ones, so your own moves stick).

### 4. Working with the GitHub release flow

- The plugin ships as a **package**: after changing code run `npm run build` to produce `dist/plugin.zip` (**build locally and commit it** — CI does not build), then push to `main`.
- Release: push a tag `vX.Y.Z` (keep `plugin.json`'s `version` in step with the tag); the GitHub Actions release workflow attaches the repo's `dist/plugin.zip` to the Release.
- Update your NextTodo: `nexttodo install vkboy/nexttodo-notion` (or update in the app). Updating **keeps data, token and the import ledger**, so nothing is re-imported.
- Note: `nexttodo install <local zip>` creates a **separate plugin id** (`file/...`) and does not override the repository plugin; update via the repository id for real upgrades.

### 5. Caveats

- The integration token lives in the plugin's own data, synced across your NextTodo devices, used only to call `api.notion.com`.
- Share the database with the integration in Notion, or nothing is read; when a folder is a relation, share the related database too.
- Times follow the **device's local timezone**; a time range's start/end are written back together.
- Auto-import/sync runs in the plugin's background while NextTodo is open; enabling the background asks you to approve the capability once.

## Setup

1. Create an internal integration at https://www.notion.so/my-integrations and copy its token (starts with `secret_`).
2. Open the database page, click "•••" at the top right → "Connections" → add the integration, otherwise nothing can be read.
3. Copy the database page link (or its 32-character ID).

## Use

- Open "Settings → Plugins → Notion Database", enter the token and database link, click "Test connection", and in "Fields" confirm (most are auto-detected): **Name** (title), **Time** (date; its start is the task's start, its end is the due), **Folder** (**single-select**, whose value is a NextTodo folder name), **Completed** (checkbox, optional). Opening settings or clicking "Test connection" fills any empty field from the property name and type, and saves it.
- Once configured, the plugin's background will:
  - **auto-import** unfinished Notion pages as NextTodo tasks, with start/due taken from the Time column; a non-empty Folder value imports into the folder of that name (**single-select**, created if missing); each imported task **gets a reminder at its start time** automatically (at the start when it has a time, else 00:00 on the start day);
  - **auto-sync** changes made in Notion (the time range) into imported tasks about every 2 minutes; tasks imported earlier but still at the root are **refiled** into their Folder (only root ones, so your own moves stick);
  - write back to Notion when you change a task's start/due or complete it.
- The "Notion Database" page lists only unfinished pages; tap a row to open Notion; tap "Done (N)" to expand or collapse finished pages.

## Permissions

- read: read database rows, tell whether imported tasks still exist, receive task change events.
- write: auto-create tasks and apply Notion's changes back to tasks.
- network: connect to `api.notion.com` to read the database and write back on time changes/completion.

## Notes

- The integration token is stored in the plugin's own data, synced across your NextTodo devices, used only to call `api.notion.com`.
- Auto-import/sync runs in the plugin's background while NextTodo is open; updating to the version with a background asks you to approve the new capability once.
- Imported once only: a page already imported (or a task you deleted) is never re-created. Importing writes the source Notion link into the task description.
