# Notion Database

Connect a database from Notion, import only **unfinished** pages; keep NextTodo's **start time / due date** in sync with Notion's **start / due** both ways; and write completion back to Notion's **completed** checkbox.

## Setup

1. Create an internal integration at https://www.notion.so/my-integrations and copy its token (starts with `secret_`).
2. Open the database page, click "•••" at the top right → "Connections" → add the integration, otherwise nothing can be read.
3. Copy the database page link (or its 32-character ID).

## Use

- Open "Settings → Plugins → Notion Database", enter the token and database link, and click "Test connection".
- Once connected, in "Fields" choose the properties for **Name** (title), **Start time** (date), **End time** (date) and **Completed** (checkbox).
- On the "Notion Database" page, browse rows: tap one to open its Notion page; only **unfinished** pages show "Import", finished ones show "Done"; "Import all" imports every unfinished page not imported yet.

## Two-way sync

- **NextTodo → Notion**: change an imported task's start or due time in NextTodo, and the plugin's background writes it to the matching Notion field; completing the task ticks Notion's "completed" checkbox.
- **Notion → NextTodo**: after changing start/due in Notion, open or "Refresh" the "Notion Database" page to pull those changes back into the imported tasks.

## Permissions

- read: read database rows, tell whether imported tasks still exist, and receive task change events.
- write: create NextTodo tasks from Notion pages, and apply Notion's changes back to tasks.
- network: connect to `api.notion.com` to read the database and write back on time changes or completion.

## Notes

- The integration token is stored in the plugin's own data, synced across your NextTodo devices, and used only to call `api.notion.com`.
- Writing back to Notion runs in the plugin's background while NextTodo is open. Updating to the version with a background asks you to approve the new capability once.
- Importing writes the Notion page link into the task's description, so you can get back to the source.
