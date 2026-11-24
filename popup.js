import { STORAGE_KEYS, getSolvedAcDate, handleKey, normalizeHandle } from "./shared.js";

const elements = {
  addForm: document.querySelector("#addHandleForm"),
  handleInput: document.querySelector("#handleInput"),
  memoInput: document.querySelector("#memoInput"),
  addButton: document.querySelector("#addButton"),
  handleList: document.querySelector("#handleList"),
  emptyState: document.querySelector("#emptyState"),
  collectorTitle: document.querySelector("#collectorTitle"),
  editButton: document.querySelector("#editButton"),
  cancelEditButton: document.querySelector("#cancelEditButton"),
  collectButton: document.querySelector("#collectButton"),
  collectLabel: document.querySelector("#collectLabel"),
  status: document.querySelector("#statusMessage"),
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
let profiles = {};
let hasCredentials = false;
let activeCollection = null;
let collectionProgress = null;
let statusMessage = "";
let statusKind = "";

function visibleHandles() {
  return draftHandles ?? handles;
}

function setStatus(message, kind = "") {
  statusMessage = message;
  statusKind = kind;
  elements.status.textContent = message;
  elements.status.className = `status-message ${kind}`.trim();
}

function openSettings() {
  chrome.runtime.openOptionsPage();
}

function formatCollectionTime(timestamp) {
  if (!timestamp) return "없음";
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return "없음";

  const period = date.getHours() < 12 ? "오전" : "오후";
  const hour = date.getHours() % 12 || 12;
  const minute = String(date.getMinutes()).padStart(2, "0");
  return `${period} ${String(hour).padStart(2, "0")}:${minute}`;
}

function profileLabel(handle, memoMap = memos) {
  const memo = memoMap[handleKey(handle)];
  return memo ? `${handle}(${memo})` : handle;
}

function makeRow(handle) {
  const row = document.createElement("article");
  row.className = "handle-row";

  const avatar = document.createElement("span");
  avatar.className = "avatar";
  avatar.setAttribute("aria-hidden", "true");
  const profile = profiles[handleKey(handle)];
  if (profile?.thumbnailDataUrl) {
    const image = document.createElement("img");
    image.src = profile.thumbnailDataUrl;
    image.alt = "";
    image.addEventListener("error", () => {
      avatar.replaceChildren(document.createTextNode(handle.slice(0, 1) || "?"));
    }, { once: true });
    avatar.append(image);
  } else {
    avatar.textContent = handle.slice(0, 1) || "?";
  }

  const info = document.createElement("div");
  info.className = "handle-info";

  const name = document.createElement("a");
  name.className = "handle-name";
  name.textContent = profileLabel(handle);
  name.href = `https://solved.ac/u/${encodeURIComponent(handle)}`;
  name.target = "_blank";
  name.rel = "noopener noreferrer";
  name.setAttribute("aria-label", `${profileLabel(handle)} solved.ac 프로필 열기`);

  const result = results[handleKey(handle)];
  const todayResult = result?.date === getSolvedAcDate() ? result : null;
  const detail = document.createElement("p");
  detail.className = "handle-result";
  detail.textContent = `마지막 수집: ${formatCollectionTime(result?.lastCollectedAt)}`;
  info.append(name);

  if (draftHandles) {
    const memoInput = document.createElement("input");
    memoInput.className = "memo-edit-input";
    memoInput.type = "text";
    memoInput.maxLength = 40;
    memoInput.placeholder = "별명/메모";
    memoInput.setAttribute("aria-label", `${handle} 별명/메모`);
    memoInput.value = draftMemos[handleKey(handle)] || "";
    memoInput.addEventListener("input", () => {
      const memo = memoInput.value.trim();
      if (memo) draftMemos[handleKey(handle)] = memo;
      else delete draftMemos[handleKey(handle)];
      name.textContent = profileLabel(handle, draftMemos);
      name.setAttribute("aria-label", `${name.textContent} solved.ac 프로필 열기`);
    });
    info.append(memoInput);
  }
  info.append(detail);

  const count = document.createElement("span");
  count.className = "solved-count";
  const countValue = document.createElement("span");
  const countLabel = document.createElement("small");
  if (!todayResult) {
    countValue.className = "not-collected";
    countValue.textContent = "수집 전";
    countLabel.textContent = "";
  } else if (todayResult.error) {
    countValue.className = "error-count";
    countValue.textContent = "오류";
    countLabel.textContent = "재시도";
    row.classList.add("has-error");
    row.title = todayResult.error;
  } else {
    countValue.textContent = String(todayResult.solvedCount);
    countLabel.textContent = "문제";
  }
  count.append(countValue, countLabel);

  if (draftHandles) {
    const remove = document.createElement("button");
    remove.className = "remove-button";
    remove.type = "button";
    remove.textContent = "×";
    remove.setAttribute("aria-label", `${handle} 삭제`);
    remove.addEventListener("click", () => {
      draftHandles = draftHandles.filter((savedHandle) => savedHandle !== handle);
      delete draftMemos[handleKey(handle)];
      render();
    });
    row.append(avatar, info, count, remove);
  } else {
    const collectButton = document.createElement("button");
    collectButton.className = "row-collect-button";
    collectButton.type = "button";
    const isCollecting = activeCollection?.type === "one" && handleKey(activeCollection.handle) === handleKey(handle);
    collectButton.textContent = isCollecting ? "수집 중..." : "수집";
    collectButton.disabled = !hasCredentials || activeCollection !== null;
    collectButton.setAttribute("aria-label", `${handle} ${collectButton.textContent}`);
    collectButton.addEventListener("click", () => collectOne(handle));
    row.append(avatar, info, count, collectButton);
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
  elements.collectButton.classList.toggle("busy", activeCollection?.type === "all");
  elements.collectLabel.textContent = "전체 수집";
  elements.status.textContent = statusMessage;
  elements.status.className = `status-message ${statusKind}`.trim();
  if (activeCollection?.type === "one") {
    elements.status.textContent = `${activeCollection.handle} 수집 중...`;
    elements.status.className = "status-message";
  } else if (activeCollection?.type === "all" && collectionProgress) {
    elements.status.textContent = `전체 수집 중... (${collectionProgress.completed}/${collectionProgress.total})`;
    elements.status.className = "status-message";
  }
}

async function loadState() {
  const stored = await chrome.storage.local.get([
    STORAGE_KEYS.credentials,
    STORAGE_KEYS.credentialsValidated,
    STORAGE_KEYS.handles,
    STORAGE_KEYS.results,
    STORAGE_KEYS.handleMemos,
    STORAGE_KEYS.profileCache
  ]);
  hasCredentials = Boolean(
    stored[STORAGE_KEYS.credentialsValidated]
    && stored[STORAGE_KEYS.credentials]?.clientId
    && stored[STORAGE_KEYS.credentials]?.clientSecret
  );
  handles = stored[STORAGE_KEYS.handles] || [];
  results = stored[STORAGE_KEYS.results] || {};
  memos = stored[STORAGE_KEYS.handleMemos] || {};
  profiles = stored[STORAGE_KEYS.profileCache] || {};
  elements.versionLabel.textContent = `인피케이 알고단속기 v${chrome.runtime.getManifest().version}`;
  render();
  requestProfileRefresh();
}

async function addHandle(event) {
  event.preventDefault();
  if (draftHandles || activeCollection) return;
  const handle = normalizeHandle(elements.handleInput.value);
  const memo = elements.memoInput.value.trim();
  if (!handle) return;

  if (handles.some((savedHandle) => handleKey(savedHandle) === handleKey(handle))) {
    setStatus("이미 등록된 핸들이에요.", "error");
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
  requestProfileRefresh([handle]);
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
    await chrome.runtime.sendMessage({ type: "PRUNE_PROFILE_CACHE", handles }).catch(() => {});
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

function requestProfileRefresh(targetHandles = handles) {
  if (!hasCredentials || !targetHandles.length) return;
  chrome.runtime.sendMessage({ type: "REFRESH_PROFILES", handles: targetHandles }).catch(() => {});
}

function listenForProfileUpdates() {
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== "local" || !changes[STORAGE_KEYS.profileCache]) return;
    profiles = changes[STORAGE_KEYS.profileCache].newValue || {};
    render();
  });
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
  setStatus("");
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
      setStatus(response?.error || "수집을 시작하지 못했습니다.", "error");
      return;
    }
    await saveResults([response.result]);
    if (response.result.error) setStatus(response.result.error, "error");
  } catch {
    setStatus("수집 중 문제가 발생했습니다. 잠시 후 다시 시도해 주세요.", "error");
  } finally {
    activeCollection = null;
    render();
  }
}

async function collectAll() {
  if (!hasCredentials || !handles.length || activeCollection || draftHandles) return;
  setStatus("");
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
      setStatus(response?.error || "수집을 시작하지 못했습니다.", "error");
      return;
    }

    await saveResults(response.results);
    const errors = response.results.filter((result) => result.error).length;
    if (errors) {
      const credentialError = response.results.find((result) =>
        result.error === "수집용 인증 키 등록이 필요해요."
        || result.error === "수집용 인증 키가 유효하지 않아요. 재등록이 필요해요."
      );
      setStatus(credentialError?.error || `${errors}명의 수집에 실패했어요.`, "error");
    }
  } catch {
    setStatus("수집 중 문제가 발생했습니다. 잠시 후 다시 시도해 주세요.", "error");
  } finally {
    activeCollection = null;
    collectionProgress = null;
    render();
  }
}

elements.addForm.addEventListener("submit", addHandle);
elements.editButton.addEventListener("click", toggleEdit);
elements.cancelEditButton.addEventListener("click", cancelEdit);
elements.collectButton.addEventListener("click", collectAll);
elements.settingsButton.addEventListener("click", openSettings);
elements.openSettingsButton.addEventListener("click", openSettings);
listenForProfileUpdates();
listenForProgress();
loadState().catch(() => setStatus("확장 프로그램 저장소를 읽을 수 없습니다.", "error"));
