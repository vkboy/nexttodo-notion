# Notion Database

Connect a database from Notion, browse its pages inside NextTodo, and import them as tasks in one tap. Good for bringing a task or content database you keep in Notion into NextTodo.

## Setup

1. Create an internal integration at https://www.notion.so/my-integrations and copy its token (starts with `secret_`).
2. Open the database page, click "•••" at the top right → "Connections" → add the integration, otherwise nothing can be read.
3. Copy the database page link (or its 32-character ID).

## Use

- Open "Settings → Plugins → Notion Database", enter the token and database link, and click "Test connection".
- Once connected, choose which properties hold the title, status and due date.
- On the "Notion Database" page, browse the rows: tap one to open its Notion page; tap "Import" to turn it into a NextTodo task; "Import all" imports every page not imported yet. Imported tasks get a "Notion" badge, and tapping opens them.

## Permissions

- read: tell whether an imported task still exists (to show "Open" or "Import").
- write: create NextTodo tasks from Notion pages.
- network: connect only to `api.notion.com`, to read the database you specify.

## Notes

- The integration token is stored in the plugin's own data, synced across your NextTodo devices, and used only to call `api.notion.com`.
- Importing writes the Notion page link into the task's description, so you can get back to the source.
