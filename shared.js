export const STORAGE_KEYS = {
  credentials: "apiCredentials",
  credentialsValidated: "credentialsValidated",
  users: "watchedUsers",
  userSchemaVersion: "userDataSchemaVersion",
  handles: "watchedHandles",
  handleMemos: "handleMemos",
  results: "activityResults",
  rateLimitState: "apiRateLimitState"
};

export function getSolvedAcDate(date = new Date()) {
  // 기기 시간대와 무관하게 solved.ac 기준일을 한국 시간 오전 6시에 갱신한다.
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23"
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  const dayOffset = Number(values.hour) < 6 ? -1 : 0;
  const utcDate = new Date(Date.UTC(
    Number(values.year),
    Number(values.month) - 1,
    Number(values.day) + dayOffset
  ));

  return `${utcDate.getUTCFullYear()}-${String(utcDate.getUTCMonth() + 1).padStart(2, "0")}-${String(utcDate.getUTCDate()).padStart(2, "0")}`;
}

export function normalizeHandle(handle) {
  return handle.trim();
}

export function handleKey(handle) {
  return normalizeHandle(handle).toLocaleLowerCase("en-US");
}
