import { STORAGE_KEYS, getLocalDateString, handleKey, normalizeHandle } from "./shared.js";

const elements = {
  addForm: document.querySelector("#addHandleForm"),
  handleInput: document.querySelector("#handleInput"),
  handleList: document.querySelector("#handleList"),
  emptyState: document.querySelector("#emptyState"),
  userCount: document.querySelector("#userCount"),
  collectButton: document.querySelector("#collectButton"),
  collectLabel: document.querySelector("#collectLabel"),
  status: document.querySelector("#statusMessage"),
  credentialNotice: document.querySelector("#credentialNotice"),
  settingsButton: document.querySelector("#settingsButton"),
  openSettingsButton: document.querySelector("#openSettingsButton")
};

let handles = [];
let results = {};
let hasCredentials = false;
let collecting = false;

function setStatus(message, kind = "") {
  elements.status.textContent = message;
  elements.status.className = `status-message ${kind}`.trim();
}

function openSettings() {
  chrome.runtime.openOptionsPage();
}

function makeRow(handle) {
  const row = document.createElement("article");
  row.className = "handle-row";

  const avatar = document.createElement("span");
  avatar.className = "avatar";
  avatar.textContent = handle.slice(0, 1) || "?";
  avatar.setAttribute("aria-hidden", "true");

  const info = document.createElement("div");
  info.className = "handle-info";

  const name = document.createElement("p");
  name.className = "handle-name";
  name.textContent = handle;

  const result = results[handleKey(handle)];
  const detail = document.createElement("p");
  detail.className = "handle-result";
  detail.textContent = result
    ? result.error || `${result.date} · solved.ac 기준`
    : "수집 전";

  info.append(name, detail);

  const count = document.createElement("span");
  count.className = "solved-count";
  count.textContent = result?.solvedCount == null ? "—" : String(result.solvedCount);
  const unit = document.createElement("small");
  unit.textContent = result?.solvedCount == null ? "문제" : "문제";
  count.append(unit);

  const remove = document.createElement("button");
  remove.className = "remove-button";
  remove.type = "button";
  remove.textContent = "×";
  remove.setAttribute("aria-label", `${handle} 삭제`);
  remove.addEventListener("click", () => removeHandle(handle));

  row.append(avatar, info, count, remove);
  return row;
}

function render() {
  elements.userCount.textContent = `${handles.length}명`;
  elements.handleList.replaceChildren(...handles.map(makeRow));
  elements.emptyState.hidden = handles.length > 0;
  elements.credentialNotice.hidden = hasCredentials;
  elements.collectButton.disabled = !hasCredentials || handles.length === 0 || collecting;
  elements.addForm.querySelectorAll("input, button").forEach((control) => {
    control.disabled = collecting;
  });
  elements.handleList.querySelectorAll("button").forEach((control) => {
    control.disabled = collecting;
  });
  elements.collectButton.classList.toggle("busy", collecting);
  elements.collectLabel.textContent = collecting ? "수집 중" : "전체 수집";
}

async function loadState() {
  const stored = await chrome.storage.local.get([
    STORAGE_KEYS.credentials,
    STORAGE_KEYS.credentialsValidated,
    STORAGE_KEYS.handles,
    STORAGE_KEYS.results
  ]);
  hasCredentials = Boolean(
    stored[STORAGE_KEYS.credentialsValidated]
    && stored[STORAGE_KEYS.credentials]?.clientId
    && stored[STORAGE_KEYS.credentials]?.clientSecret
  );
  handles = stored[STORAGE_KEYS.handles] || [];
  results = stored[STORAGE_KEYS.results] || {};
  render();

  if (!handles.length) setStatus("사용자 핸들을 추가해 주세요.");
  else if (!hasCredentials) setStatus("인증 정보를 등록하면 전체 수집을 할 수 있어요.");
  else setStatus("수집할 사용자를 준비했어요.");
}

async function addHandle(event) {
  event.preventDefault();
  const handle = normalizeHandle(elements.handleInput.value);
  if (!handle) return;

  if (handles.some((savedHandle) => handleKey(savedHandle) === handleKey(handle))) {
    setStatus("이미 등록된 핸들이에요.", "error");
    return;
  }

  handles = [...handles, handle];
  await chrome.storage.local.set({ [STORAGE_KEYS.handles]: handles });
  elements.handleInput.value = "";
  render();
  setStatus(`${handle} 핸들을 추가했어요.`, "success");
}

async function removeHandle(handle) {
  handles = handles.filter((savedHandle) => savedHandle !== handle);
  delete results[handleKey(handle)];
  await chrome.storage.local.set({
    [STORAGE_KEYS.handles]: handles,
    [STORAGE_KEYS.results]: results
  });
  render();
  setStatus(`${handle} 핸들을 삭제했어요.`);
}

function listenForProgress() {
  chrome.runtime.onMessage.addListener((message) => {
    if (message?.type !== "COLLECTION_PROGRESS" || !collecting) return;
    if (message.completed >= message.total) {
      setStatus("수집 결과를 정리하고 있어요.");
    } else {
      setStatus(`${message.completed + 1}/${message.total}명 확인 중 · ${message.handle}`);
    }
  });
}

async function collectAll() {
  if (!hasCredentials || !handles.length || collecting) return;
  collecting = true;
  render();
  setStatus("solved.ac에서 활동 정보를 가져오고 있어요.");

  try {
    const response = await chrome.runtime.sendMessage({
      type: "COLLECT_ALL",
      handles,
      date: getLocalDateString()
    });

    if (!response?.ok) {
      setStatus(response?.error || "수집을 시작하지 못했습니다.", "error");
      return;
    }

    for (const result of response.results) {
      results[handleKey(result.handle)] = result;
    }
    await chrome.storage.local.set({ [STORAGE_KEYS.results]: results });
    const errors = response.results.filter((result) => result.error).length;
    setStatus(errors ? `수집 완료 · ${errors}명은 확인이 필요해요.` : "전체 수집을 완료했어요.", errors ? "error" : "success");
  } catch {
    setStatus("수집 중 문제가 발생했습니다. 잠시 후 다시 시도해 주세요.", "error");
  } finally {
    collecting = false;
    render();
  }
}

elements.addForm.addEventListener("submit", addHandle);
elements.collectButton.addEventListener("click", collectAll);
elements.settingsButton.addEventListener("click", openSettings);
elements.openSettingsButton.addEventListener("click", openSettings);
listenForProgress();
loadState().catch(() => setStatus("확장 프로그램 저장소를 읽을 수 없습니다.", "error"));
