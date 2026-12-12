# Notion Database

Connect a database from Notion, browse its pages in NextTodo showing **name, start time, end time and completed**, and import them as tasks. When you mark a task done in NextTodo, it **ticks the "completed" checkbox back in Notion**.

## Setup

1. Create an internal integration at https://www.notion.so/my-integrations and copy its token (starts with `secret_`).
2. Open the database page, click "•••" at the top right → "Connections" → add the integration, otherwise nothing can be read.
3. Copy the database page link (or its 32-character ID).

## Use

- Open "Settings → Plugins → Notion Database", enter the token and database link, and click "Test connection".
- Once connected, in "Fields" choose the properties for **Name** (title), **Start time** (date), **End time** (date) and **Completed** (checkbox). Start/End need date properties; Completed needs a Checkbox property.
- On the "Notion Database" page, browse rows: tap one to open its Notion page; "Import" turns it into a NextTodo task (start → start, end → due, done → marked done); "Import all" imports every page not imported yet.
- Afterwards, when you complete a task imported from Notion, the plugin ticks the matching Notion page's "completed" checkbox automatically.

## Permissions

- read: read the database rows, tell whether imported tasks still exist, and receive completion events.
- write: create NextTodo tasks from Notion pages.
- network: connect to `api.notion.com` to read the database and write completion back.

## Notes

- The integration token is stored in the plugin's own data, synced across your NextTodo devices, and used only to call `api.notion.com`.
- Completion write-back runs in the plugin's background while NextTodo is open. Updating to the version with a background asks you to approve the new capability once.
- Importing writes the Notion page link into the task's description, so you can get back to the source.
