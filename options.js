import { STORAGE_KEYS } from "./shared.js";

const elements = {
  savedView: document.querySelector("#savedView"),
  formView: document.querySelector("#formView"),
  formTitle: document.querySelector("#formTitle"),
  form: document.querySelector("#credentialsForm"),
  clientId: document.querySelector("#clientId"),
  clientSecret: document.querySelector("#clientSecret"),
  verifyButton: document.querySelector("#verifyButton"),
  saveButton: document.querySelector("#saveButton"),
  changeButton: document.querySelector("#changeButton"),
  resetButton: document.querySelector("#resetButton"),
  cancelButton: document.querySelector("#cancelButton"),
  message: document.querySelector("#formMessage")
};

let hasSavedCredentials = false;
let verifiedValues = null;

function currentValues() {
  return {
    clientId: elements.clientId.value.trim(),
    clientSecret: elements.clientSecret.value.trim()
  };
}

function valuesMatch(left, right) {
  return Boolean(left && right && left.clientId === right.clientId && left.clientSecret === right.clientSecret);
}

function setMessage(message, kind = "") {
  elements.message.textContent = message;
  elements.message.className = `form-message ${kind}`.trim();
}

function updateButtons() {
  const values = currentValues();
  const hasBoth = Boolean(values.clientId && values.clientSecret);
  const verified = valuesMatch(verifiedValues, values);
  elements.verifyButton.disabled = !hasBoth;
  elements.saveButton.disabled = !verified;
}

function showSavedView() {
  // 저장한 시크릿이 숨겨진 입력칸에 남지 않도록 관리 화면으로 전환할 때 지운다.
  elements.form.reset();
  verifiedValues = null;
  elements.formView.hidden = true;
  elements.savedView.hidden = false;
}

function showFormView() {
  verifiedValues = null;
  elements.form.reset();
  elements.formView.hidden = false;
  elements.savedView.hidden = true;
  elements.formTitle.textContent = hasSavedCredentials ? "수집용 인증 키 변경" : "수집용 인증 키 등록";
  elements.cancelButton.hidden = !hasSavedCredentials;
  setMessage("");
  updateButtons();
  elements.clientId.focus();
}

async function loadState() {
  const stored = await chrome.storage.local.get([
    STORAGE_KEYS.credentials,
    STORAGE_KEYS.credentialsValidated
  ]);
  const credentials = stored[STORAGE_KEYS.credentials];
  hasSavedCredentials = Boolean(
    stored[STORAGE_KEYS.credentialsValidated]
    && credentials?.clientId
    && credentials?.clientSecret
  );

  if (hasSavedCredentials) showSavedView();
  else showFormView();
}

async function verifyCredentials() {
  const values = currentValues();
  elements.verifyButton.disabled = true;
  elements.saveButton.disabled = true;
  setMessage("solved.ac API에 수집용 인증 키를 확인하고 있어요.");

  try {
    const response = await chrome.runtime.sendMessage({
      type: "VALIDATE_CREDENTIALS",
      credentials: values
    });

    if (!response?.ok) {
      verifiedValues = null;
      setMessage(response?.error || "수집용 인증 키를 확인하지 못했습니다.", "error");
      return;
    }

    verifiedValues = values;
    setMessage("수집용 인증 키가 확인됐어요. 저장 버튼을 눌러 적용해 주세요.", "success");
  } catch {
    verifiedValues = null;
    setMessage("확장 프로그램과 통신할 수 없습니다. 다시 시도해 주세요.", "error");
  } finally {
    updateButtons();
  }
}

async function saveCredentials(event) {
  event.preventDefault();
  const values = currentValues();
  if (!valuesMatch(verifiedValues, values)) return;

  elements.saveButton.disabled = true;
  setMessage("수집용 인증 키를 저장하고 있어요.");

  try {
    // 새 자격 증명을 한 저장 작업으로 덮어써 검증 전 기존 값을 잃지 않도록 한다.
    await chrome.storage.local.set({
      [STORAGE_KEYS.credentials]: values,
      [STORAGE_KEYS.credentialsValidated]: true
    });
    hasSavedCredentials = true;
    verifiedValues = null;
    showSavedView();
  } catch {
    setMessage("저장에 실패했습니다. 기존 수집용 인증 키는 유지됩니다.", "error");
    updateButtons();
  }
}

function cancelChanges() {
  verifiedValues = null;
  showSavedView();
}

async function resetCredentials() {
  const confirmed = window.confirm("저장된 수집용 인증 키(Client ID와 Client Secret)를 삭제할까요? 사용자 목록과 수집 결과는 유지됩니다.");
  if (!confirmed) return;

  try {
    await chrome.storage.local.remove([
      STORAGE_KEYS.credentials,
      STORAGE_KEYS.credentialsValidated
    ]);
    hasSavedCredentials = false;
    verifiedValues = null;
    showFormView();
    setMessage("수집용 인증 키를 초기화했습니다.", "success");
  } catch {
    window.alert("수집용 인증 키를 초기화하지 못했습니다. 다시 시도해 주세요.");
  }
}

elements.clientId.addEventListener("input", () => {
  verifiedValues = null;
  setMessage("");
  updateButtons();
});
elements.clientSecret.addEventListener("input", () => {
  verifiedValues = null;
  setMessage("");
  updateButtons();
});
elements.verifyButton.addEventListener("click", verifyCredentials);
elements.form.addEventListener("submit", saveCredentials);
elements.changeButton.addEventListener("click", showFormView);
elements.cancelButton.addEventListener("click", cancelChanges);
elements.resetButton.addEventListener("click", resetCredentials);

loadState().catch(() => {
  elements.savedView.hidden = true;
  elements.formView.hidden = false;
  setMessage("확장 프로그램 저장소를 읽을 수 없습니다.", "error");
});
