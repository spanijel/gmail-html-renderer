import { buildPreviewDocument, normalizeDownloadName } from "./preview-policy.js";

const extensionApi = globalThis.browser ?? globalThis.chrome;
const titleElement = document.querySelector("#title");
const sourceElement = document.querySelector("#source");
const previewElement = document.querySelector("#preview");
const errorElement = document.querySelector("#error");
const noticeElement = document.querySelector("#notice");
const remoteToggle = document.querySelector("#allow-remote");
const downloadButton = document.querySelector("#download");

let attachment = null;

void initialize();

async function initialize() {
  const params = new URLSearchParams(location.search);
  const error = params.get("error");
  if (error) {
    showError(error);
    return;
  }

  const id = params.get("id");
  if (!id) {
    showError("The preview identifier is missing.");
    return;
  }

  const key = `preview:${id}`;
  const stored = await extensionApi.storage.session.get(key);
  attachment = stored[key] || null;
  await extensionApi.storage.session.remove(key);

  if (!attachment?.html) {
    showError("The preview expired. Return to Gmail and choose Render HTML safely again.");
    return;
  }

  titleElement.textContent = attachment.title || "attachment.html";
  const sourceParts = [];
  if (attachment.sourceLabel) {
    sourceParts.push(`From ${attachment.sourceLabel}`);
  }
  if (attachment.charset) {
    sourceParts.push(`Decoded as ${attachment.charset}`);
  }
  sourceElement.textContent = sourceParts.join(" • ");
  render();

  remoteToggle.addEventListener("change", render);
  downloadButton.addEventListener("click", downloadOriginal);
}

function render() {
  previewElement.srcdoc = buildPreviewDocument(attachment.html, remoteToggle.checked);
  noticeElement.textContent = remoteToggle.checked
    ? "Remote images and styles are allowed. Scripts, forms, embedded frames, plug-ins, and navigation remain blocked."
    : "Safe preview - scripts, forms, embedded frames, plug-ins, navigation, and remote content are blocked.";
}

function downloadOriginal() {
  const blob = new Blob([attachment.html], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = normalizeDownloadName(attachment.title);
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

function showError(message) {
  titleElement.textContent = "Unable to render attachment";
  sourceElement.textContent = "";
  errorElement.textContent = message;
  errorElement.hidden = false;
  previewElement.hidden = true;
  remoteToggle.closest("label").hidden = true;
  downloadButton.hidden = true;
  noticeElement.hidden = true;
}
