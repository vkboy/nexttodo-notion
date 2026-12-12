// The plugin's settings: the integration token, the database, and which properties map to name/start/end/done.
import "./settings.css";
import { getDatabase, parseDatabaseId, readConfig, saveMapping, say, suggestMapping, type DatabaseInfo, type Mapping, type PropInfo } from "./notion";

const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;

const tokenInput = $<HTMLInputElement>("#token");
const databaseInput = $<HTMLInputElement>("#database");
const testBtn = $("#test");
const statusEl = $("#status");
const mappingEl = $("#mapping");
const titleValue = $("#title-value");
const timeSelect = $<HTMLSelectElement>("#time-select");
const folderSelect = $<HTMLSelectElement>("#folder-select");
const doneSelect = $<HTMLSelectElement>("#done-select");

let mapping: Mapping = { title: "", time: "", folder: "", done: "" };
let db: DatabaseInfo | null = null;

function setStatus(text: string, kind: "ok" | "error" | "muted") {
  statusEl.textContent = text;
  statusEl.dataset.kind = kind;
}

/** Fills a <select> with "none" plus the given properties, keeping `current` when it is still offered. */
function fillSelect(select: HTMLSelectElement, properties: PropInfo[], current: string, emptyHint: string) {
  const none = document.createElement("option");
  none.value = "";
  none.textContent = properties.length ? say().none : emptyHint;
  const options = properties.map((property) => {
    const option = document.createElement("option");
    option.value = property.name;
    option.textContent = property.name;
    return option;
  });
  select.replaceChildren(none, ...options);
  select.value = properties.some((property) => property.name === current) ? current : "";
}

function renderMapping() {
  if (!db) {
    mappingEl.hidden = true;
    return;
  }
  mappingEl.hidden = false;
  const s = say();
  const titleProperty = db.properties.find((property) => property.type === "title");
  if (titleProperty) mapping.title = titleProperty.name;
  titleValue.textContent = titleProperty ? titleProperty.name : s.autoDetected;
  const dateProps = db.properties.filter((property) => property.type === "date");
  // Folder is a single-select by design, so a multi-select property is not offered here.
  const folderProps = db.properties.filter((property) =>
    ["select", "status", "rich_text", "relation"].includes(property.type),
  );
  const checkboxProps = db.properties.filter((property) => property.type === "checkbox");
  fillSelect(timeSelect, dateProps, mapping.time, s.noDateProp);
  fillSelect(folderSelect, folderProps, mapping.folder, s.noFolderProp);
  fillSelect(doneSelect, checkboxProps, mapping.done, s.noCheckboxProp);
}

function applyLabels() {
  const s = say();
  $("#settings-title").textContent = s.settingsTitle;
  $("#token-label").textContent = s.tokenLabel;
  $("#token-hint").textContent = s.tokenHint;
  $("#database-label").textContent = s.databaseLabel;
  $("#database-hint").textContent = s.databaseHint;
  $("#mapping-title").textContent = s.mappingTitle;
  $("#fields-title-label").textContent = s.titleField;
  $("#time-label").textContent = s.timeField;
  $("#folder-label").textContent = s.folderField;
  $("#done-label").textContent = s.doneField;
  testBtn.textContent = s.test;
  if (db) renderMapping();
}

async function test() {
  const s = say();
  const token = tokenInput.value.trim();
  const database = parseDatabaseId(databaseInput.value);
  if (!token || !database) {
    setStatus(s.needTokenDb, "error");
    return;
  }
  setStatus(s.testing, "muted");
  testBtn.setAttribute("disabled", "");
  try {
    await nt.storage.set("token", token);
    await nt.storage.set("database", database);
    db = await getDatabase(token, database);
    databaseInput.value = database;
    mapping = suggestMapping(db, mapping);
    setStatus(s.testOk(db.title || database), "ok");
    renderMapping();
    await saveMapping(mapping);
  } catch (error) {
    db = null;
    mappingEl.hidden = true;
    setStatus(s.testFail(error instanceof Error ? error.message : String(error)), "error");
  } finally {
    testBtn.removeAttribute("disabled");
  }
}

async function load() {
  const s = say();
  const config = await readConfig();
  mapping = config.mapping;
  tokenInput.value = config.token;
  databaseInput.value = config.database;
  if (config.token && config.database) {
    try {
      db = await getDatabase(config.token, config.database);
      const suggested = suggestMapping(db, mapping);
      if (JSON.stringify(suggested) !== JSON.stringify(mapping)) {
        mapping = suggested;
        await saveMapping(mapping);
      }
      renderMapping();
      setStatus(s.testOk(db.title || config.database), "ok");
    } catch (error) {
      db = null;
      setStatus(s.testFail(error instanceof Error ? error.message : String(error)), "error");
    }
  }
}

testBtn.addEventListener("click", () => void test());
timeSelect.addEventListener("change", () => {
  mapping.time = timeSelect.value;
  void saveMapping(mapping);
});
folderSelect.addEventListener("change", () => {
  mapping.folder = folderSelect.value;
  void saveMapping(mapping);
});
doneSelect.addEventListener("change", () => {
  mapping.done = doneSelect.value;
  void saveMapping(mapping);
});
tokenInput.addEventListener("change", () => void nt.storage.set("token", tokenInput.value.trim()));
databaseInput.addEventListener("change", () => {
  const id = parseDatabaseId(databaseInput.value);
  if (id) {
    databaseInput.value = id;
    void nt.storage.set("database", id);
  }
});
nt.on("context", () => void applyLabels());

applyLabels();
void load();
