// The plugin's settings: the Notion integration token, the database, and which properties hold what.
import "./settings.css";
import { getDatabase, parseDatabaseId, readConfig, saveMapping, say, type DatabaseInfo, type Mapping, type PropInfo } from "./notion";

type SelectLike = HTMLElement & { value: string };

const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;

const tokenInput = $<HTMLInputElement>("#token");
const databaseInput = $<HTMLInputElement>("#database");
const testBtn = $("#test");
const statusEl = $("#status");
const mappingEl = $("#mapping");
const titleValue = $("#title-value");
const statusSelect = $<SelectLike>("#status-select");
const dueSelect = $<SelectLike>("#due-select");

let mapping: Mapping = { title: "", status: "", due: "" };
let db: DatabaseInfo | null = null;

function setStatus(text: string, kind: "ok" | "error" | "muted") {
  statusEl.textContent = text;
  statusEl.dataset.kind = kind;
}

function fillSelect(select: SelectLike, properties: PropInfo[], current: string) {
  const none = document.createElement("option");
  none.value = "";
  none.textContent = say().none;
  const options = properties.map((property) => {
    const option = document.createElement("option");
    option.value = property.name;
    option.textContent = property.name;
    return option;
  });
  select.replaceChildren(none, ...options);
  select.value = current;
}

function renderMapping() {
  if (!db) {
    mappingEl.hidden = true;
    return;
  }
  mappingEl.hidden = false;
  const titleProperty = db.properties.find((property) => property.type === "title");
  if (titleProperty) mapping.title = titleProperty.name;
  titleValue.textContent = titleProperty ? titleProperty.name : "";
  fillSelect(statusSelect, db.properties.filter((property) => property.type === "select" || property.type === "status"), mapping.status);
  fillSelect(dueSelect, db.properties.filter((property) => property.type === "date"), mapping.due);
}

function applyLabels() {
  const s = say();
  $("#settings-title").textContent = s.settingsTitle;
  $("#token-label").textContent = s.tokenLabel;
  $("#token-hint").textContent = s.tokenHint;
  $("#database-label").textContent = s.databaseLabel;
  $("#database-hint").textContent = s.databaseHint;
  $("#mapping-title").textContent = s.mappingTitle;
  $("#title-label").textContent = s.titleProp;
  $("#status-label").textContent = s.statusProp;
  $("#due-label").textContent = s.dueProp;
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
      renderMapping();
      setStatus(s.testOk(db.title || config.database), "ok");
    } catch (error) {
      db = null;
      setStatus(s.testFail(error instanceof Error ? error.message : String(error)), "error");
    }
  }
}

testBtn.addEventListener("click", () => void test());
statusSelect.addEventListener("change", () => {
  mapping.status = statusSelect.value;
  void saveMapping(mapping);
});
dueSelect.addEventListener("change", () => {
  mapping.due = dueSelect.value;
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
