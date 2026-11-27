import { STORAGE_KEYS, getSolvedAcDate, handleKey, normalizeHandle } from "./shared.js";

const USER_SCHEMA_VERSION = 1;

const elements = {
  addUserForm: document.querySelector("#addUserForm"),
  userHandleInput: document.querySelector("#userHandleInput"),
  userMemoInput: document.querySelector("#userMemoInput"),
  addUserButton: document.querySelector("#addUserButton"),
  addHandleFormMessage: document.querySelector("#addHandleFormMessage"),
  handleList: document.querySelector("#handleList"),
  emptyState: document.querySelector("#emptyState"),
  collectorTitle: document.querySelector("#collectorTitle"),
  collectButton: document.querySelector("#collectButton"),
  collectLabel: document.querySelector("#collectLabel"),
  collectionMessage: document.querySelector("#collectionMessage"),
  credentialNotice: document.querySelector("#credentialNotice"),
  settingsButton: document.querySelector("#settingsButton"),
  openSettingsButton: document.querySelector("#openSettingsButton"),
  versionLabel: document.querySelector("#versionLabel")
};

let users = [];
let results = {};
let hasCredentials = false;
let activeCollection = null;
let collectionProgress = null;
let editingUser = null;
let editingError = "";
let pendingDeleteUserId = null;

function setCollectionError(message) {
  elements.collectionMessage.textContent = message;
  elements.collectionMessage.hidden = !message;
}

function setAddError(message) {
  elements.addHandleFormMessage.textContent = message;
  elements.addHandleFormMessage.hidden = !message;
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

function formatLastCollected(timestamp, handleChanged) {
  if (!timestamp) return "수집이 필요해요.";
  const collectedAt = new Date(timestamp);
  if (Number.isNaN(collectedAt.getTime())) return "수집이 필요해요.";

  const daysAgo = localDayNumber(new Date()) - localDayNumber(collectedAt);
  let label;
  if (daysAgo <= 0) label = `마지막 수집: ${formatTime(collectedAt)}`;
  else if (daysAgo === 1) label = `마지막 수집: 어제 ${formatTime(collectedAt)}`;
  else label = `마지막 수집: ${daysAgo}일 전`;

  return handleChanged ? `${label} / 핸들 변경됨` : label;
}

function createButton(label, className, onClick, ariaLabel = label) {
  const button = document.createElement("button");
  button.className = `button ${className}`.trim();
  button.type = "button";
  button.textContent = label;
  button.setAttribute("aria-label", ariaLabel);
  button.addEventListener("click", onClick);
  return button;
}

function makeUserCard(user) {
  const isEditing = editingUser?.id === user.id;
  const card = document.createElement("article");
  card.className = `user-card${isEditing ? " is-editing" : ""}`;

  const content = document.createElement("div");
  content.className = "user-card-main";

  const info = document.createElement("div");
  info.className = "user-info";

  if (isEditing) {
    const handleInput = document.createElement("input");
    handleInput.className = "user-edit-input user-edit-handle";
    handleInput.type = "text";
    handleInput.maxLength = 64;
    handleInput.value = editingUser.handle;
    handleInput.placeholder = "solved.ac 핸들";
    handleInput.setAttribute("aria-label", "solved.ac 핸들 수정");
    handleInput.addEventListener("input", () => {
      editingUser.handle = handleInput.value;
      editingError = "";
      card.querySelector(".edit-error")?.remove();
    });

    const memoInput = document.createElement("input");
    memoInput.className = "user-edit-input user-edit-memo";
    memoInput.type = "text";
    memoInput.maxLength = 40;
    memoInput.value = editingUser.memo;
    memoInput.placeholder = "별명/메모(선택)";
    memoInput.setAttribute("aria-label", "별명/메모 수정(선택)");
    memoInput.addEventListener("input", () => {
      editingUser.memo = memoInput.value;
      editingError = "";
      card.querySelector(".edit-error")?.remove();
    });

    info.append(handleInput, memoInput);
    if (editingError) {
      const error = document.createElement("p");
      error.className = "handle-error edit-error";
      error.textContent = editingError;
      info.append(error);
    }
    if (pendingDeleteUserId === user.id) {
      const confirmation = document.createElement("p");
      confirmation.className = "delete-confirmation";
      confirmation.textContent = "이 사용자를 삭제할까요?";
      info.append(confirmation);
    }
  } else {
    const name = document.createElement("a");
    name.className = "user-handle";
    name.textContent = user.handle;
    name.href = `https://solved.ac/u/${encodeURIComponent(user.handle)}`;
    name.target = "_blank";
    name.rel = "noopener noreferrer";
    name.setAttribute("aria-label", `${user.handle} solved.ac 프로필 열기`);
    info.append(name);

    if (user.memo) {
      const memoText = document.createElement("p");
      memoText.className = "user-memo";
      memoText.textContent = user.memo;
      info.append(memoText);
    }
  }

  const result = results[user.id];
  const today = getSolvedAcDate();
  const todayResult = result?.date === today && Number.isFinite(result.solvedCount)
    ? result
    : null;
  const currentError = result?.error && result.errorDate === today ? result.error : null;
  if (currentError) card.classList.add("has-error");
  const handleChanged = Boolean(
    result?.lastCollectedAt
      && result.queriedHandle
      && handleKey(result.queriedHandle) !== handleKey(user.handle)
  );

  const detail = document.createElement("p");
  detail.className = "user-result";
  detail.textContent = formatLastCollected(result?.lastCollectedAt, handleChanged);
  info.append(detail);

  if (currentError) {
    const error = document.createElement("p");
    error.className = "handle-error";
    error.textContent = currentError;
    info.append(error);
  }

  const count = document.createElement("span");
  count.className = "solved-count";
  if (todayResult) {
    count.textContent = `${todayResult.solvedCount}문제`;
  } else if (currentError) {
    count.classList.add("error-count");
    count.textContent = "오류";
  } else {
    count.classList.add("not-collected");
    count.textContent = "수집 전";
  }

  const actions = document.createElement("div");
  actions.className = "user-card-actions";

  if (isEditing) {
    if (pendingDeleteUserId === user.id) {
      const confirmDeleteButton = createButton("삭제", "primary-danger card-action-button", () => deleteUser(user.id));
      const keepButton = createButton("유지", "secondary-blue card-action-button", cancelDeleteRequest);
      actions.append(confirmDeleteButton, keepButton);
    } else {
      const saveButton = createButton("저장", "primary-blue card-action-button", () => saveUserEdit(user.id));
      const cancelButton = createButton("취소", "secondary-blue card-action-button", cancelUserEdit);
      const deleteButton = createButton("삭제", "secondary-danger card-action-button", () => requestDeleteUser(user.id));
      actions.append(saveButton, cancelButton, deleteButton);
    }
  } else {
    const collectButton = createButton(
      activeCollection?.type === "one" && handleKey(activeCollection.handle) === handleKey(user.handle)
        ? "수집 중..."
        : "수집",
      "secondary-blue card-action-button",
      () => collectOne(user.handle),
      `${user.handle} 개별 수집`
    );
    collectButton.disabled = !hasCredentials || activeCollection !== null || editingUser !== null;

    const editButton = createButton("편집", "secondary-blue card-action-button", () => startUserEdit(user));
    editButton.disabled = activeCollection !== null || editingUser !== null;
    actions.append(collectButton, editButton);
  }

  content.append(info, count, actions);
  card.append(content);
  return card;
}

function render() {
  elements.collectorTitle.textContent = `사용자 목록 (${users.length}명)`;
  elements.handleList.replaceChildren(...users.map(makeUserCard));
  elements.emptyState.hidden = users.length > 0;
  elements.credentialNotice.hidden = hasCredentials;

  elements.addUserForm.querySelectorAll("input, button").forEach((control) => {
    control.disabled = editingUser !== null || activeCollection !== null;
  });

  elements.collectButton.disabled = !hasCredentials
    || users.length === 0
    || activeCollection !== null
    || editingUser !== null;
  elements.collectLabel.textContent = "전체 수집";
  if (activeCollection?.type === "all" && collectionProgress) {
    elements.collectLabel.textContent = `수집 중.. (${collectionProgress.completed}/${collectionProgress.total})`;
  }
}

function createUserId() {
  return crypto.randomUUID();
}

function normalizeStoredResult(result, fallbackHandle) {
  if (!result || typeof result !== "object") return null;
  const queriedHandle = result.queriedHandle || result.handle || fallbackHandle;
  return {
    ...result,
    queriedHandle,
    lastCollectedAt: result.lastCollectedAt || result.collectedAt || null,
    errorDate: result.error ? result.errorDate || result.date || null : null
  };
}

async function loadState() {
  const stored = await chrome.storage.local.get([
    STORAGE_KEYS.credentials,
    STORAGE_KEYS.credentialsValidated,
    STORAGE_KEYS.users,
    STORAGE_KEYS.userSchemaVersion,
    STORAGE_KEYS.handles,
    STORAGE_KEYS.results,
    STORAGE_KEYS.handleMemos
  ]);

  hasCredentials = Boolean(
    stored[STORAGE_KEYS.credentialsValidated]
    && stored[STORAGE_KEYS.credentials]?.clientId
    && stored[STORAGE_KEYS.credentials]?.clientSecret
  );

  const storedUsers = stored[STORAGE_KEYS.users];
  const isCurrentSchema = Array.isArray(storedUsers)
    && stored[STORAGE_KEYS.userSchemaVersion] === USER_SCHEMA_VERSION
    && storedUsers.every((user) => typeof user?.id === "string" && user.id && typeof user.handle === "string")
    && new Set(storedUsers.map((user) => user.id)).size === storedUsers.length;
  const legacyHandles = Array.isArray(stored[STORAGE_KEYS.handles])
    ? stored[STORAGE_KEYS.handles]
    : [];
  const sourceUsers = Array.isArray(storedUsers)
    ? storedUsers
    : legacyHandles.map((handle) => ({ handle }));
  const storedResults = stored[STORAGE_KEYS.results] || {};
  const storedMemos = stored[STORAGE_KEYS.handleMemos] || {};
  const seenIds = new Set();
  const seenHandles = new Set();
  const nextResults = {};

  users = sourceUsers.flatMap((source) => {
    const rawHandle = typeof source === "string"
      ? source
      : typeof source?.handle === "string" ? source.handle : "";
    const handle = normalizeHandle(rawHandle);
    const key = handleKey(handle);
    if (!handle || seenHandles.has(key)) return [];
    seenHandles.add(key);

    let id = typeof source === "object" && typeof source.id === "string" ? source.id : "";
    if (!id || seenIds.has(id)) id = createUserId();
    seenIds.add(id);

    const rawMemo = typeof source === "object" && typeof source.memo === "string"
      ? source.memo
      : storedMemos[key];
    const user = {
      id,
      handle,
      memo: typeof rawMemo === "string" ? rawMemo.trim() : ""
    };
    const rawResult = storedResults[id] || storedResults[key];
    const normalizedResult = normalizeStoredResult(rawResult, handle);
    if (normalizedResult) nextResults[id] = normalizedResult;
    return [user];
  });
  results = nextResults;

  if (!isCurrentSchema) {
    // 새 사용자 ID를 먼저 저장하고 결과를 옮긴 뒤 버전을 기록한다.
    // 중간 저장에 실패해도 남아 있는 레거시 키로 다음 실행에서 이어서 변환할 수 있다.
    await chrome.storage.local.set({ [STORAGE_KEYS.users]: users });
    await chrome.storage.local.set({ [STORAGE_KEYS.results]: results });
    await chrome.storage.local.set({ [STORAGE_KEYS.userSchemaVersion]: USER_SCHEMA_VERSION });
  }

  elements.versionLabel.textContent = `인피케이 알고단속기 v${chrome.runtime.getManifest().version}`;
  render();
}

async function persistUsersAndResults() {
  await chrome.storage.local.set({
    [STORAGE_KEYS.users]: users,
    [STORAGE_KEYS.results]: results,
    [STORAGE_KEYS.userSchemaVersion]: USER_SCHEMA_VERSION
  });
}

async function addUser(event) {
  event.preventDefault();
  if (editingUser || activeCollection) return;
  setAddError("");

  const handle = normalizeHandle(elements.userHandleInput.value);
  const memo = elements.userMemoInput.value.trim();
  if (!handle) return;

  if (users.some((user) => handleKey(user.handle) === handleKey(handle))) {
    setAddError("이미 등록된 핸들이에요.");
    return;
  }

  users = [...users, { id: createUserId(), handle, memo }];
  await persistUsersAndResults();
  elements.userHandleInput.value = "";
  elements.userMemoInput.value = "";
  render();
}

function startUserEdit(user) {
  if (activeCollection || editingUser) return;
  editingUser = { id: user.id, handle: user.handle, memo: user.memo };
  editingError = "";
  pendingDeleteUserId = null;
  render();
}

async function saveUserEdit(userId) {
  if (!editingUser || editingUser.id !== userId) return;
  const handle = normalizeHandle(editingUser.handle);
  const memo = editingUser.memo.trim();

  if (!handle) {
    editingError = "solved.ac 핸들을 입력해 주세요.";
    render();
    return;
  }
  if (users.some((user) => user.id !== userId && handleKey(user.handle) === handleKey(handle))) {
    editingError = "이미 등록된 핸들이에요.";
    render();
    return;
  }

  editingError = "";
  users = users.map((user) => user.id === userId ? { ...user, handle, memo } : user);
  editingUser = null;
  await persistUsersAndResults();
  render();
}

function cancelUserEdit() {
  if (!editingUser) return;
  editingUser = null;
  editingError = "";
  pendingDeleteUserId = null;
  render();
}

function requestDeleteUser(userId) {
  if (!editingUser || editingUser.id !== userId) return;
  pendingDeleteUserId = userId;
  editingError = "";
  render();
}

function cancelDeleteRequest() {
  pendingDeleteUserId = null;
  render();
}

async function deleteUser(userId) {
  if (!editingUser || editingUser.id !== userId) return;

  users = users.filter((user) => user.id !== userId);
  delete results[userId];
  editingUser = null;
  editingError = "";
  pendingDeleteUserId = null;
  await persistUsersAndResults();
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
    const user = users.find((savedUser) => handleKey(savedUser.handle) === handleKey(result.handle));
    if (!user) continue;

    const previous = results[user.id];
    if (result.error) {
      results[user.id] = previous
        ? { ...previous, error: result.error, errorDate: result.date }
        : {
            ...result,
            queriedHandle: result.handle,
            solvedCount: null,
            lastCollectedAt: null,
            errorDate: result.date
          };
      continue;
    }

    results[user.id] = {
      ...result,
      queriedHandle: result.handle,
      lastCollectedAt: result.collectedAt,
      error: null,
      errorDate: null
    };
    delete results[user.id].collectedAt;
  }
  await chrome.storage.local.set({ [STORAGE_KEYS.results]: results });
}

async function collectOne(handle) {
  if (!hasCredentials || activeCollection || editingUser) return;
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
  if (!hasCredentials || !users.length || activeCollection || editingUser) return;
  setCollectionError("");
  activeCollection = { type: "all" };
  collectionProgress = { completed: 0, total: users.length };
  render();

  try {
    const response = await chrome.runtime.sendMessage({
      type: "COLLECT_ALL",
      handles: users.map((user) => user.handle),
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

elements.addUserForm.addEventListener("submit", addUser);
elements.userHandleInput.addEventListener("input", () => setAddError(""));
elements.userMemoInput.addEventListener("input", () => setAddError(""));
elements.collectButton.addEventListener("click", collectAll);
elements.settingsButton.addEventListener("click", openSettings);
elements.openSettingsButton.addEventListener("click", openSettings);
listenForProgress();
loadState().catch(() => setCollectionError("확장 프로그램 저장소를 읽을 수 없습니다."));
