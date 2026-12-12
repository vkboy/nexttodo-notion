# Notion Database

Connect a database from Notion: **unfinished** pages are auto-imported as NextTodo tasks, where the **Time** range's start/end become the task's **start / due** and the **Folder** names the folder it goes into; a task's **start/due** sync with Notion **both ways automatically**; completion is written back to Notion. The page shows only unfinished pages, with finished ones **collapsed** below.

## Setup

1. Create an internal integration at https://www.notion.so/my-integrations and copy its token (starts with `secret_`).
2. Open the database page, click "•••" at the top right → "Connections" → add the integration, otherwise nothing can be read.
3. Copy the database page link (or its 32-character ID).

## Use

- Open "Settings → Plugins → Notion Database", enter the token and database link, click "Test connection", and in "Fields" confirm (most are auto-detected): **Name** (title), **Time** (date; its start is the task's start, its end is the due), **Folder** (select/multi-select/status/text/relation whose value is a NextTodo folder name), **Completed** (checkbox, optional). Opening settings or clicking "Test connection" fills any empty field from the property name and type, and saves it.
- Once configured, the plugin's background will:
  - **auto-import** unfinished Notion pages as NextTodo tasks, with start/due taken from the Time range; a non-empty Folder value imports into the folder of that name (a multi-select picks the first name that already exists, else creates it); each imported task **gets a reminder at its start time** automatically (at the start when it has a time, else 00:00 on the start day);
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
