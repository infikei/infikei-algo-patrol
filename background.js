import { STORAGE_KEYS, handleKey } from "./shared.js";

const API_BASE = "https://solved.ac/api/v4";
const PROFILE_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const PROFILE_THUMBNAIL_SIZE = 96;

class ApiError extends Error {
  constructor(message, status, retryAfter = null) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

function apiHeaders(credentials) {
  return {
    Accept: "application/json",
    "x-client-id": credentials.clientId,
    "x-client-secret": credentials.clientSecret
  };
}

function getRetryTimestamp(retryAfter) {
  if (retryAfter) {
    const seconds = Number(retryAfter);
    if (Number.isFinite(seconds) && seconds >= 0) return Date.now() + seconds * 1000;

    const retryDate = Date.parse(retryAfter);
    if (Number.isFinite(retryDate)) return Math.max(Date.now(), retryDate);
  }

  // 서버가 Retry-After를 보내지 않는 예외 상황에는 짧은 대기 시간을 둔다.
  return Date.now() + 60_000;
}

function formatWait(timestamp) {
  const seconds = Math.max(1, Math.ceil((timestamp - Date.now()) / 1000));
  return `${seconds}초 후`;
}

async function assertRateLimitElapsed(credentials) {
  const stored = await chrome.storage.local.get(STORAGE_KEYS.rateLimitState);
  const state = stored[STORAGE_KEYS.rateLimitState];
  const retryAt = state?.clientId === credentials.clientId ? state.until : null;
  if (retryAt && retryAt > Date.now()) {
    throw new ApiError(`API 요청 한도에 도달했습니다. ${formatWait(retryAt)} 다시 시도해 주세요.`, 429, retryAt);
  }
}

async function requestJson(url, credentials) {
  let response;

  try {
    response = await fetch(url, {
      method: "GET",
      headers: apiHeaders(credentials)
    });
  } catch {
    throw new ApiError("solved.ac에 연결할 수 없습니다.", 0);
  }

  if (!response.ok) {
    const payload = await response.json().catch(() => null);
    const apiCode = payload?.code;
    const retryAfter = response.headers.get("Retry-After");
    const retryAt = response.status === 429 ? getRetryTimestamp(retryAfter) : null;
    const message = response.status === 429
      ? `API 요청 한도에 도달했습니다. ${formatWait(retryAt)} 다시 시도해 주세요.`
      : apiErrorMessage(response.status, apiCode);

    if (response.status === 429) {
      await chrome.storage.local.set({
        [STORAGE_KEYS.rateLimitState]: { clientId: credentials.clientId, until: retryAt }
      });
    }

    throw new ApiError(message, response.status, retryAfter);
  }

  return response.json();
}

function apiErrorMessage(status, apiCode) {
  const normalizedCode = typeof apiCode === "string" ? apiCode.toUpperCase() : "";
  if (["MISSING_CLIENT_CREDENTIALS", "MISSING_CLIENT_ID", "MISSING_CLIENT_SECRET"].includes(normalizedCode)) {
    return "수집용 인증 키 등록이 필요해요.";
  }
  if (status === 401) return "수집용 인증 키가 유효하지 않아요. 재등록이 필요해요.";
  if (status === 403) return "앱에 이 API를 사용할 권한이 없습니다.";
  if (status === 404) return "solved.ac 사용자를 찾을 수 없습니다.";
  if (status === 429) return "API 요청 한도에 도달했습니다.";
  if (status === 0) return "solved.ac에 연결할 수 없습니다.";
  return apiCode ? `solved.ac API 오류 (${apiCode})` : `solved.ac API 오류 (${status})`;
}

async function validateCredentials(credentials) {
  const clientId = credentials?.clientId?.trim();
  const clientSecret = credentials?.clientSecret?.trim();

  if (!clientId || !clientSecret) {
    throw new ApiError("Client ID와 Client Secret을 모두 입력해 주세요.", 0);
  }

  await assertRateLimitElapsed({ clientId, clientSecret });
  // 문제 목록 조회는 공개 읽기 API라 사용자 핸들 없이 앱 인증을 확인할 수 있다.
  await requestJson(`${API_BASE}/problems?page=1`, { clientId, clientSecret });
  return { clientId, clientSecret };
}

async function getStoredCredentials() {
  const stored = await chrome.storage.local.get([
    STORAGE_KEYS.credentials,
    STORAGE_KEYS.credentialsValidated
  ]);
  const credentials = stored[STORAGE_KEYS.credentials];

  if (!stored[STORAGE_KEYS.credentialsValidated] || !credentials?.clientId || !credentials?.clientSecret) {
    throw new ApiError("수집용 인증 키 등록이 필요해요.", 401);
  }

  return credentials;
}

function encodeHandle(handle) {
  return encodeURIComponent(handle);
}

async function fetchDailyActivity(handle, date, credentials) {
  const query = new URLSearchParams({ from: date, to: date });
  const url = `${API_BASE}/users/${encodeHandle(handle)}/activity/days?${query}`;
  const payload = await requestJson(url, credentials);
  const resultDate = payload.to || date;
  const day = payload.days?.find((activity) => activity.day === resultDate);

  return {
    handle,
    date: resultDate,
    solvedCount: day?.solvedCount ?? 0,
    error: null
  };
}

function notifyProgress(completed, total, handle) {
  // 팝업이 닫힌 경우 수집 자체는 계속 진행하고 알림 실패만 무시한다.
  chrome.runtime.sendMessage({
    type: "COLLECTION_PROGRESS",
    completed,
    total,
    handle
  }).catch(() => {});
}

async function fetchOne(handle, date, credentials) {
  try {
    return {
      ...(await fetchDailyActivity(handle, date, credentials)),
      collectedAt: new Date().toISOString()
    };
  } catch (error) {
    return {
      handle,
      date,
      solvedCount: null,
      error: error.message || "조회 중 오류가 발생했습니다.",
      httpStatus: error.status ?? 0
    };
  }
}

async function collectOne(handle, date) {
  const credentials = await getStoredCredentials();
  await assertRateLimitElapsed(credentials);
  return fetchOne(handle, date, credentials);
}

async function collectAll(handles, date) {
  const credentials = await getStoredCredentials();
  await assertRateLimitElapsed(credentials);
  const results = [];

  for (const [index, handle] of handles.entries()) {
    const result = await fetchOne(handle, date, credentials);
    results.push(result);
    notifyProgress(index + 1, handles.length, handle);

    // 429는 앱 전체 한도에 영향을 주므로 같은 배치의 다음 요청도 잠시 멈춘다.
    if (result.httpStatus === 429) {
      for (const pendingHandle of handles.slice(index + 1)) {
        results.push({
          handle: pendingHandle,
          date,
          solvedCount: null,
          error: "요청 한도 대기 중이라 이번 수집에서 건너뛰었습니다."
        });
      }
      break;
    }
  }

  return results;
}

function isAllowedProfileImageUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:"
      && (url.hostname === "solved.ac" || url.hostname === "static.solved.ac");
  } catch {
    return false;
  }
}

async function makeThumbnailDataUrl(imageUrl) {
  if (!isAllowedProfileImageUrl(imageUrl)) return null;

  // 프로필 사진 서버에는 API 인증 헤더를 보내지 않는다.
  const response = await fetch(imageUrl, { headers: { Accept: "image/*" } });
  if (!response.ok || !response.headers.get("Content-Type")?.startsWith("image/")) return null;

  const bitmap = await createImageBitmap(await response.blob());
  try {
    const side = Math.min(bitmap.width, bitmap.height);
    const canvas = new OffscreenCanvas(PROFILE_THUMBNAIL_SIZE, PROFILE_THUMBNAIL_SIZE);
    const context = canvas.getContext("2d");
    if (!context) return null;

    // 목록에서 쓰는 정사각형 아바타에 맞춰 가운데를 자르고 작은 WebP로 저장한다.
    context.drawImage(
      bitmap,
      (bitmap.width - side) / 2,
      (bitmap.height - side) / 2,
      side,
      side,
      0,
      0,
      PROFILE_THUMBNAIL_SIZE,
      PROFILE_THUMBNAIL_SIZE
    );
    const thumbnail = await canvas.convertToBlob({ type: "image/webp", quality: 0.8 });
    const bytes = new Uint8Array(await thumbnail.arrayBuffer());
    let binary = "";
    for (let offset = 0; offset < bytes.length; offset += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
    }
    return `data:image/webp;base64,${btoa(binary)}`;
  } finally {
    bitmap.close();
  }
}

async function saveProfileCache(cache) {
  await chrome.storage.local.set({ [STORAGE_KEYS.profileCache]: cache });
}

async function isHandleStillWatched(handle) {
  const stored = await chrome.storage.local.get(STORAGE_KEYS.handles);
  return (stored[STORAGE_KEYS.handles] || []).some((savedHandle) => handleKey(savedHandle) === handleKey(handle));
}

async function refreshProfiles(handles) {
  const credentials = await getStoredCredentials();
  let stored = await chrome.storage.local.get(STORAGE_KEYS.profileCache);
  let cache = stored[STORAGE_KEYS.profileCache] || {};

  for (const handle of handles) {
    const key = handleKey(handle);
    const previous = cache[key] || {};
    const lastAttempt = Date.parse(previous.attemptedAt || "");
    if (Number.isFinite(lastAttempt) && Date.now() - lastAttempt < PROFILE_CACHE_TTL_MS) continue;

    try {
      await assertRateLimitElapsed(credentials);
      const attemptedAt = new Date().toISOString();
      cache[key] = { ...previous, attemptedAt };
      await saveProfileCache(cache);

      const payload = await requestJson(`${API_BASE}/users/${encodeHandle(handle)}`, credentials);
      const imageUrl = payload?.profileImageUrl;
      let updated;

      if (!imageUrl) {
        updated = { attemptedAt, imageUrl: null, thumbnailDataUrl: null };
      } else if (imageUrl === previous.imageUrl && previous.thumbnailDataUrl) {
        updated = { attemptedAt, imageUrl, thumbnailDataUrl: previous.thumbnailDataUrl };
      } else {
        const thumbnailDataUrl = await makeThumbnailDataUrl(imageUrl);
        updated = thumbnailDataUrl
          ? { attemptedAt, imageUrl, thumbnailDataUrl }
          : { ...previous, attemptedAt };
      }

      if (await isHandleStillWatched(handle)) {
        cache[key] = updated;
        await saveProfileCache(cache);
      }
    } catch (error) {
      // 프로필을 못 불러와도 풀이 수집은 계속할 수 있고, 429면 남은 프로필 조회를 멈춘다.
      if (error.status === 429) break;
      if (await isHandleStillWatched(handle)) {
        cache[key] = { ...previous, attemptedAt: cache[key]?.attemptedAt };
        await saveProfileCache(cache);
      }
    }
  }
}

let profileRefreshQueue = Promise.resolve();

function refreshProfilesOnce(handles) {
  const task = profileRefreshQueue.then(() => refreshProfiles(handles));
  profileRefreshQueue = task.catch(() => {});
  return task;
}

function pruneProfileCache(handles) {
  const task = profileRefreshQueue.then(async () => {
    const stored = await chrome.storage.local.get(STORAGE_KEYS.profileCache);
    const cache = stored[STORAGE_KEYS.profileCache] || {};
    const watchedKeys = new Set(handles.map(handleKey));
    for (const key of Object.keys(cache)) {
      if (!watchedKeys.has(key)) delete cache[key];
    }
    await saveProfileCache(cache);
  });
  profileRefreshQueue = task.catch(() => {});
  return task;
}

let collectionInProgress = false;

function respondWithCollection(sendResponse, operation) {
  if (collectionInProgress) {
    sendResponse({ ok: false, error: "다른 수집 작업이 진행 중입니다." });
    return;
  }

  collectionInProgress = true;
  operation()
    .then(
      (result) => {
        collectionInProgress = false;
        sendResponse({ ok: true, ...result });
      },
      (error) => {
        collectionInProgress = false;
        sendResponse({ ok: false, error: error.message });
      }
    );
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === "VALIDATE_CREDENTIALS") {
    validateCredentials(message.credentials)
      .then(() => sendResponse({ ok: true }))
      .catch((error) => sendResponse({ ok: false, error: error.message }));
    return true;
  }

  if (message?.type === "COLLECT_ALL") {
    respondWithCollection(sendResponse, async () => {
      await profileRefreshQueue;
      return { results: await collectAll(message.handles || [], message.date) };
    });
    return true;
  }

  if (message?.type === "COLLECT_ONE") {
    respondWithCollection(sendResponse, async () => {
      await profileRefreshQueue;
      return { result: await collectOne(message.handle, message.date) };
    });
    return true;
  }

  if (message?.type === "REFRESH_PROFILES") {
    if (collectionInProgress) {
      sendResponse({ ok: true, skipped: true });
      return false;
    }
    refreshProfilesOnce(message.handles || [])
      .then(() => sendResponse({ ok: true }))
      .catch((error) => sendResponse({ ok: false, error: error.message }));
    return true;
  }

  if (message?.type === "PRUNE_PROFILE_CACHE") {
    pruneProfileCache(message.handles || [])
      .then(() => sendResponse({ ok: true }))
      .catch((error) => sendResponse({ ok: false, error: error.message }));
    return true;
  }

  return false;
});
