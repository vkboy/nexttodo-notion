# Notion Database

Connect a database from Notion: **unfinished** pages are auto-imported as NextTodo tasks (with **start / due** times); a task's **start/due** sync with Notion **both ways automatically**; completion is written back to Notion. The page shows only unfinished pages, with finished ones **collapsed** below.

## Setup

1. Create an internal integration at https://www.notion.so/my-integrations and copy its token (starts with `secret_`).
2. Open the database page, click "•••" at the top right → "Connections" → add the integration, otherwise nothing can be read.
3. Copy the database page link (or its 32-character ID).

## Use

- Open "Settings → Plugins → Notion Database", enter the token and database link, click "Test connection", and in "Fields" choose **Name** (title), **Start time** (date), **End time** (date), **Completed** (checkbox).
- Once configured, the plugin's background will:
  - **auto-import** unfinished Notion pages as NextTodo tasks, with start and due times;
  - **auto-sync** changes made in Notion (start/due) into imported tasks about every 2 minutes;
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
