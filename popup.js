import { STORAGE_KEYS, getSolvedAcDate, handleKey, normalizeHandle } from "./shared.js";

const elements = {
  addForm: document.querySelector("#addHandleForm"),
  handleInput: document.querySelector("#handleInput"),
  memoInput: document.querySelector("#memoInput"),
  addButton: document.querySelector("#addButton"),
  addMessage: document.querySelector("#addMessage"),
  handleList: document.querySelector("#handleList"),
  emptyState: document.querySelector("#emptyState"),
  collectorTitle: document.querySelector("#collectorTitle"),
  editButton: document.querySelector("#editButton"),
  cancelEditButton: document.querySelector("#cancelEditButton"),
  collectButton: document.querySelector("#collectButton"),
  collectLabel: document.querySelector("#collectLabel"),
  collectionMessage: document.querySelector("#collectionMessage"),
  credentialNotice: document.querySelector("#credentialNotice"),
  settingsButton: document.querySelector("#settingsButton"),
  openSettingsButton: document.querySelector("#openSettingsButton"),
  versionLabel: document.querySelector("#versionLabel")
};

let handles = [];
let draftHandles = null;
let memos = {};
let draftMemos = null;
let results = {};
let hasCredentials = false;
let activeCollection = null;
let collectionProgress = null;

function visibleHandles() {
  return draftHandles ?? handles;
}

function setCollectionError(message) {
  elements.collectionMessage.textContent = message;
  elements.collectionMessage.hidden = !message;
}

function setAddError(message) {
  elements.addMessage.textContent = message;
  elements.addMessage.hidden = !message;
}

function openSettings() {
  chrome.runtime.openOptionsPage();
}

function formatTime(date) {
  const period = date.getHours() < 12 ? "오전" : "오후";
  const hour = date.getHours() % 12 || 12;
  const minute = String(date.getMinutes()).padStart(2, "0");
  return `${period} ${String(hour).padStart(2, "0")}:${minute}`;
}

function localDayNumber(date) {
  // 경과 24시간이 아니라 현지 달력 날짜 차이를 사용해 자정 직후도 어제로 표시한다.
  return Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000);
}

function formatLastCollected(timestamp) {
  if (!timestamp) return "수집이 필요해요.";
  const collectedAt = new Date(timestamp);
  if (Number.isNaN(collectedAt.getTime())) return "수집이 필요해요.";

  const daysAgo = localDayNumber(new Date()) - localDayNumber(collectedAt);
  if (daysAgo <= 0) return `마지막 수집: ${formatTime(collectedAt)}`;
  if (daysAgo === 1) return `마지막 수집: 어제 ${formatTime(collectedAt)}`;
  return `마지막 수집: ${daysAgo}일 전`;
}

function makeRow(handle) {
  const row = document.createElement("article");
  row.className = "handle-row";

  const info = document.createElement("div");
  info.className = "handle-info";

  const name = document.createElement("a");
  name.className = "handle-name";
  name.textContent = handle;
  name.href = `https://solved.ac/u/${encodeURIComponent(handle)}`;
  name.target = "_blank";
  name.rel = "noopener noreferrer";
  name.setAttribute("aria-label", `${handle} solved.ac 프로필 열기`);

  const memo = (draftMemos ?? memos)[handleKey(handle)] || "";

  const result = results[handleKey(handle)];
  const todayResult = result?.date === getSolvedAcDate() ? result : null;
  const detail = document.createElement("p");
  detail.className = "handle-result";
  detail.textContent = formatLastCollected(result?.lastCollectedAt);
  info.append(name);

  if (draftHandles) {
    const memoInput = document.createElement("input");
    memoInput.className = "memo-edit-input";
    memoInput.type = "text";
    memoInput.maxLength = 40;
    memoInput.placeholder = "별명/메모(선택)";
    memoInput.setAttribute("aria-label", `${handle} 별명/메모`);
    memoInput.value = memo;
    memoInput.addEventListener("input", () => {
      const memo = memoInput.value.trim();
      if (memo) draftMemos[handleKey(handle)] = memo;
      else delete draftMemos[handleKey(handle)];
    });
    info.append(memoInput);
  } else if (memo) {
    const memoText = document.createElement("p");
    memoText.className = "handle-memo";
    memoText.textContent = memo;
    info.append(memoText);
  }

  info.append(detail);
  if (todayResult?.error) {
    const error = document.createElement("p");
    error.className = "handle-error";
    error.textContent = todayResult.error;
    info.append(error);
  }

  const count = document.createElement("span");
  count.className = "solved-count";
  if (!todayResult) {
    count.classList.add("not-collected");
    count.textContent = "수집 전";
  } else if (todayResult.error) {
    count.classList.add("error-count");
    count.textContent = "오류";
    row.classList.add("has-error");
  } else {
    count.textContent = `${todayResult.solvedCount}문제`;
  }

  if (draftHandles) {
    const remove = document.createElement("button");
    remove.className = "button danger remove-button";
    remove.type = "button";
    remove.textContent = "×";
    remove.setAttribute("aria-label", `${handle} 삭제`);
    remove.addEventListener("click", () => {
      draftHandles = draftHandles.filter((savedHandle) => savedHandle !== handle);
      delete draftMemos[handleKey(handle)];
      render();
    });
    row.append(info, count, remove);
  } else {
    const collectButton = document.createElement("button");
    collectButton.className = "button secondary row-collect-button";
    collectButton.type = "button";
    const isCollecting = activeCollection?.type === "one" && handleKey(activeCollection.handle) === handleKey(handle);
    collectButton.textContent = isCollecting ? "수집 중..." : "수집";
    collectButton.disabled = !hasCredentials || activeCollection !== null;
    collectButton.setAttribute("aria-label", `${handle} ${collectButton.textContent}`);
    collectButton.addEventListener("click", () => collectOne(handle));
    row.append(info, count, collectButton);
  }

  return row;
}

function render() {
  const shownHandles = visibleHandles();
  elements.collectorTitle.textContent = `사용자 목록 (${shownHandles.length}명)`;
  elements.handleList.replaceChildren(...shownHandles.map(makeRow));
  elements.emptyState.hidden = shownHandles.length > 0;
  elements.credentialNotice.hidden = hasCredentials;
  elements.editButton.hidden = handles.length === 0 && !draftHandles;
  elements.cancelEditButton.hidden = !draftHandles;
  elements.editButton.textContent = draftHandles ? "저장" : "편집";
  elements.editButton.disabled = activeCollection !== null;

  elements.addForm.querySelectorAll("input, button").forEach((control) => {
    control.disabled = draftHandles !== null || activeCollection !== null;
  });

  elements.collectButton.disabled = !hasCredentials || handles.length === 0 || activeCollection !== null || draftHandles !== null;
  elements.collectLabel.textContent = "전체 수집";
  if (activeCollection?.type === "all" && collectionProgress) {
    elements.collectLabel.textContent = `수집 중.. (${collectionProgress.completed}/${collectionProgress.total})`;
  }
}

async function loadState() {
  const stored = await chrome.storage.local.get([
    STORAGE_KEYS.credentials,
    STORAGE_KEYS.credentialsValidated,
    STORAGE_KEYS.handles,
    STORAGE_KEYS.results,
    STORAGE_KEYS.handleMemos,
  ]);
  hasCredentials = Boolean(
    stored[STORAGE_KEYS.credentialsValidated]
    && stored[STORAGE_KEYS.credentials]?.clientId
    && stored[STORAGE_KEYS.credentials]?.clientSecret
  );
  handles = stored[STORAGE_KEYS.handles] || [];
  results = stored[STORAGE_KEYS.results] || {};
  memos = stored[STORAGE_KEYS.handleMemos] || {};
  elements.versionLabel.textContent = `인피케이 알고단속기 v${chrome.runtime.getManifest().version}`;
  render();
}

async function addHandle(event) {
  event.preventDefault();
  if (draftHandles || activeCollection) return;
  setAddError("");
  const handle = normalizeHandle(elements.handleInput.value);
  const memo = elements.memoInput.value.trim();
  if (!handle) return;

  if (handles.some((savedHandle) => handleKey(savedHandle) === handleKey(handle))) {
    setAddError("이미 등록된 핸들이에요.");
    return;
  }

  handles = [...handles, handle];
  if (memo) memos[handleKey(handle)] = memo;
  await chrome.storage.local.set({
    [STORAGE_KEYS.handles]: handles,
    [STORAGE_KEYS.handleMemos]: memos
  });
  elements.handleInput.value = "";
  elements.memoInput.value = "";
  render();
}

async function toggleEdit() {
  if (activeCollection) return;

  if (draftHandles) {
    // 편집 중 목록은 임시 상태이므로 저장을 눌렀을 때만 저장소와 결과를 갱신한다.
    const keptKeys = new Set(draftHandles.map(handleKey));
    for (const handle of handles) {
      const key = handleKey(handle);
      if (!keptKeys.has(key)) {
        delete results[key];
        delete draftMemos[key];
      }
    }
    handles = [...draftHandles];
    memos = { ...draftMemos };
    draftHandles = null;
    draftMemos = null;
    await chrome.storage.local.set({
      [STORAGE_KEYS.handles]: handles,
      [STORAGE_KEYS.results]: results,
      [STORAGE_KEYS.handleMemos]: memos
    });
  } else {
    draftHandles = [...handles];
    draftMemos = { ...memos };
  }
  render();
}

function cancelEdit() {
  draftHandles = null;
  draftMemos = null;
  render();
}

function listenForProgress() {
  chrome.runtime.onMessage.addListener((message) => {
    if (message?.type !== "COLLECTION_PROGRESS" || activeCollection?.type !== "all") return;
    collectionProgress = { completed: message.completed, total: message.total };
    render();
  });
}

async function saveResults(newResults) {
  for (const result of newResults) {
    const key = handleKey(result.handle);
    const previous = results[key];
    // 실패한 조회는 기존 성공 시각을 보존해 마지막 정상 수집 시각으로 보여준다.
    results[key] = {
      ...result,
      lastCollectedAt: result.error ? previous?.lastCollectedAt ?? null : result.collectedAt
    };
    delete results[key].collectedAt;
  }
  await chrome.storage.local.set({ [STORAGE_KEYS.results]: results });
}

async function collectOne(handle) {
  if (!hasCredentials || activeCollection || draftHandles) return;
  setCollectionError("");
  activeCollection = { type: "one", handle };
  collectionProgress = null;
  render();

  try {
    const response = await chrome.runtime.sendMessage({
      type: "COLLECT_ONE",
      handle,
      date: getSolvedAcDate()
    });
    if (!response?.ok) {
      setCollectionError(response?.error || "수집을 시작하지 못했습니다.");
      return;
    }
    await saveResults([response.result]);
  } catch {
    setCollectionError("수집 중 문제가 발생했습니다. 잠시 후 다시 시도해 주세요.");
  } finally {
    activeCollection = null;
    render();
  }
}

async function collectAll() {
  if (!hasCredentials || !handles.length || activeCollection || draftHandles) return;
  setCollectionError("");
  activeCollection = { type: "all" };
  collectionProgress = { completed: 0, total: handles.length };
  render();

  try {
    const response = await chrome.runtime.sendMessage({
      type: "COLLECT_ALL",
      handles,
      date: getSolvedAcDate()
    });

    if (!response?.ok) {
      setCollectionError(response?.error || "수집을 시작하지 못했습니다.");
      return;
    }

    await saveResults(response.results);
  } catch {
    setCollectionError("수집 중 문제가 발생했습니다. 잠시 후 다시 시도해 주세요.");
  } finally {
    activeCollection = null;
    collectionProgress = null;
    render();
  }
}

elements.addForm.addEventListener("submit", addHandle);
elements.handleInput.addEventListener("input", () => setAddError(""));
elements.editButton.addEventListener("click", toggleEdit);
elements.cancelEditButton.addEventListener("click", cancelEdit);
elements.collectButton.addEventListener("click", collectAll);
elements.settingsButton.addEventListener("click", openSettings);
elements.openSettingsButton.addEventListener("click", openSettings);
listenForProgress();
loadState().catch(() => setCollectionError("확장 프로그램 저장소를 읽을 수 없습니다."));
