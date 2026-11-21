export const STORAGE_KEYS = {
  credentials: "apiCredentials",
  credentialsValidated: "credentialsValidated",
  handles: "watchedHandles",
  results: "activityResults",
  rateLimitState: "apiRateLimitState"
};

export function getLocalDateString(date = new Date()) {
  // 시간대 변환 없이 브라우저가 표시하는 현재 날짜를 API 조회 범위로 사용한다.
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function normalizeHandle(handle) {
  return handle.trim();
}

export function handleKey(handle) {
  return normalizeHandle(handle).toLocaleLowerCase("en-US");
}
