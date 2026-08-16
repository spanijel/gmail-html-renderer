if (!globalThis.HtmlAttachmentDecoder && typeof importScripts === "function") {
  importScripts("html-decoder.js");
}

const MENU_ID = "render-html-attachment";
const PREVIEW_KEY_PREFIX = "preview:";
const VIEWER_ORIGIN_KEY_PREFIX = "viewer-origin:";
const MAX_PREVIEW_BYTES = 8 * 1024 * 1024;
const extensionApi = globalThis.browser ?? globalThis.chrome;
const supportsBlockingWebRequest = extensionApi.runtime.getURL("").startsWith("moz-extension://");
const pendingDownloadCaptures = new Map();
const GMAIL_URL_PATTERNS = [
  "https://mail.google.com/*",
  "https://*.googleusercontent.com/*",
];

async function installContextMenu() {
  await extensionApi.contextMenus.removeAll();
  extensionApi.contextMenus.create({
    id: MENU_ID,
    title: "Render HTML safely",
    contexts: ["page", "frame", "link"],
    documentUrlPatterns: GMAIL_URL_PATTERNS,
  });
}

extensionApi.runtime.onInstalled.addListener(() => {
  void installContextMenu().catch((error) => console.error("Unable to install context menu", error));
});
extensionApi.runtime.onStartup.addListener(() => {
  void installContextMenu().catch((error) => console.error("Unable to install context menu", error));
});

extensionApi.tabs.onRemoved.addListener((tabId) => {
  void handleViewerTabClosed(tabId);
});

extensionApi.webRequest.onBeforeRequest.addListener(
  (details) => {
    const capture = pendingDownloadCaptures.get(details.tabId);
    if (capture && isLikelyGmailAttachmentRequest(details.url)) {
      resolvePendingDownloadCapture(details.tabId, {
        url: details.url,
        recordedAt: Date.now(),
      });
      return supportsBlockingWebRequest ? { cancel: true } : undefined;
    }
    return undefined;
  },
  { urls: GMAIL_URL_PATTERNS },
  supportsBlockingWebRequest ? ["blocking"] : [],
);

extensionApi.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId !== MENU_ID || tab?.id === undefined) {
    return;
  }

  void renderFromContext(info, tab).catch(async (error) => {
    console.error("Unable to create HTML preview", error);
    await openErrorPage(error instanceof Error ? error.message : String(error));
  });
});

async function renderFromContext(info, tab) {
  let attachment = null;
  const extractionErrors = [];
  let capturedDiagnostic = "";

  if (info.linkUrl && isAllowedAttachmentUrl(info.linkUrl)) {
    try {
      attachment = await fetchAttachment(info.linkUrl);
    } catch (error) {
      extractionErrors.push(error);
    }
  }

  if (!attachment) {
    const contextUrls = [info.frameUrl, info.pageUrl, info.srcUrl]
      .filter((url, index, urls) => url && urls.indexOf(url) === index)
      .filter(isLikelyAttachmentUrl);
    for (const contextUrl of contextUrls) {
      try {
        attachment = await fetchAttachment(contextUrl);
        break;
      } catch (error) {
        extractionErrors.push(error);
      }
    }
  }

  if (!attachment) {
    try {
      const captured = await getCapturedContext(tab.id, info.frameId);
      capturedDiagnostic = captured?.diagnostic || "";
      if (captured?.attachmentUrl) {
        attachment = await fetchAttachment(captured.attachmentUrl);
        if (captured.title && attachment.title === "attachment.html") {
          attachment.title = captured.title;
        }
      } else if (captured?.html) {
        attachment = {
          html: captured.html,
          title: captured.title || tab.title || "attachment.html",
          sourceLabel: captured.sourceLabel || "Gmail",
        };
      } else if (captured?.activatePreview) {
        const requestPromise = captureNextDownloadRequest(tab.id);
        const activation = await markCapturedPreview(tab.id, info.frameId);
        if (!activation?.activated) {
          cancelPendingDownloadCapture(tab.id);
          throw new Error(
            `The Gmail attachment preview control could not be marked.${activation?.diagnostic ? ` ${activation.diagnostic}` : ""}`,
          );
        }

        const mainActivation = await triggerMainWorldPreview(
          tab.id,
          info.frameId,
          activation.marker,
        );
        if (!mainActivation?.clicked) {
          cancelPendingDownloadCapture(tab.id);
          throw new Error(
            `The marked Gmail preview control was not found in the page world.${activation?.diagnostic ? ` ${activation.diagnostic}` : ""}`,
          );
        }

        const request = await requestPromise;
        if (!request?.url) {
          throw new Error(
            `Gmail did not start an attachment preview request within 3 seconds.${activation?.diagnostic ? ` Selected control: ${activation.diagnostic}` : ""}`,
          );
        }

        attachment = await fetchAttachment(toRawAttachmentUrl(request.url));
        const selectedTitle = request.title || activation.title || captured.title;
        if (selectedTitle && attachment.title === "attachment.html") {
          attachment.title = selectedTitle;
        }
      }
    } catch (error) {
      extractionErrors.push(error);
    }
  }

  if (!attachment) {
    try {
      attachment = await extractHtmlFromFrame(tab.id, info.frameId);
    } catch (frameError) {
      extractionErrors.push(frameError);
    }
  }

  if (!attachment) {
    const detail = extractionErrors
      .map((error) => error instanceof Error ? error.message : String(error))
      .filter(Boolean)
      .join(" ");
    throw new Error(
      `Gmail did not expose the selected HTML attachment. Reload the Gmail tab once, then right-click the attachment again. ` +
      `If Gmail still hides its download URL, open the attachment and right-click directly on the source text.` +
      `${detail ? ` (${detail})` : ""}` +
      `${capturedDiagnostic ? ` Diagnostic: ${capturedDiagnostic}` : ""}`,
    );
  }

  validatePreviewSize(attachment.html);
  await openPreview(attachment, tab.id);
}

async function getCapturedContext(tabId, frameId) {
  const options = {};
  if (Number.isInteger(frameId)) {
    options.frameId = frameId;
  }

  return extensionApi.tabs.sendMessage(
    tabId,
    { type: "gmail-html-renderer:get-context-target" },
    options,
  );
}

async function markCapturedPreview(tabId, frameId) {
  const options = {};
  if (Number.isInteger(frameId)) {
    options.frameId = frameId;
  }

  return extensionApi.tabs.sendMessage(
    tabId,
    { type: "gmail-html-renderer:mark-preview" },
    options,
  );
}

async function triggerMainWorldPreview(tabId, frameId, marker) {
  const target = { tabId };
  if (Number.isInteger(frameId)) {
    target.frameIds = [frameId];
  }

  const results = await extensionApi.scripting.executeScript({
    target,
    world: "MAIN",
    args: [marker],
    func: (targetMarker) => {
      const element = Array.from(document.querySelectorAll(
        "[data-gmail-html-renderer-preview]",
      )).find((candidate) =>
        candidate.getAttribute("data-gmail-html-renderer-preview") === targetMarker);
      if (!element) {
        return { clicked: false };
      }

      const options = {
        bubbles: true,
        cancelable: true,
        composed: true,
        view: window,
        button: 0,
        buttons: 1,
      };
      if (typeof PointerEvent === "function") {
        element.dispatchEvent(new PointerEvent("pointerdown", options));
        element.dispatchEvent(new PointerEvent("pointerup", { ...options, buttons: 0 }));
      }
      element.dispatchEvent(new MouseEvent("mousedown", options));
      element.dispatchEvent(new MouseEvent("mouseup", { ...options, buttons: 0 }));
      element.click();
      element.removeAttribute("data-gmail-html-renderer-preview");
      return { clicked: true };
    },
  });

  return results[0]?.result || { clicked: false };
}

function captureNextDownloadRequest(tabId) {
  cancelPendingDownloadCapture(tabId);
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      pendingDownloadCaptures.delete(tabId);
      resolve(null);
    }, 3_000);
    pendingDownloadCaptures.set(tabId, { resolve, timer });
  });
}

function resolvePendingDownloadCapture(tabId, request) {
  const capture = pendingDownloadCaptures.get(tabId);
  if (!capture) {
    return false;
  }
  pendingDownloadCaptures.delete(tabId);
  clearTimeout(capture.timer);
  capture.resolve(request);
  return true;
}

function cancelPendingDownloadCapture(tabId) {
  const capture = pendingDownloadCaptures.get(tabId);
  if (!capture) {
    return;
  }
  pendingDownloadCaptures.delete(tabId);
  clearTimeout(capture.timer);
  capture.resolve(null);
}

function isAllowedAttachmentUrl(rawUrl) {
  try {
    const url = new URL(rawUrl);
    return (
      url.protocol === "https:" &&
      (url.hostname === "mail.google.com" ||
        url.hostname.endsWith(".googleusercontent.com"))
    );
  } catch {
    return false;
  }
}

function isLikelyAttachmentUrl(rawUrl) {
  if (!isAllowedAttachmentUrl(rawUrl)) {
    return false;
  }

  const url = new URL(rawUrl);
  if (url.hostname.endsWith(".googleusercontent.com")) {
    return true;
  }

  return /(?:attid|realattid|view=att|disp=safe|attachment)/i.test(
    `${url.pathname}${url.search}`,
  );
}

function isLikelyGmailAttachmentRequest(rawUrl) {
  if (!isAllowedAttachmentUrl(rawUrl)) {
    return false;
  }

  const url = new URL(rawUrl);
  return /(?:attid|realattid|view=att|disp=safe|attachment)/i.test(
    `${url.hostname}${url.pathname}${url.search}`,
  ) || /mail-attachment/i.test(url.hostname);
}

function toRawAttachmentUrl(rawUrl) {
  const url = new URL(rawUrl);
  if (!isAllowedAttachmentUrl(url.href)) {
    throw new Error("The captured attachment request is not on a trusted Gmail host.");
  }
  url.searchParams.set("view", "att");
  url.searchParams.set("disp", "attd");
  return url.href;
}

async function fetchAttachment(url) {
  const response = await fetch(url, {
    credentials: "include",
    redirect: "follow",
  });

  if (!response.ok) {
    throw new Error(`Attachment download returned HTTP ${response.status}.`);
  }

  if (!isAllowedAttachmentUrl(response.url)) {
    throw new Error("Gmail redirected the attachment request to an authentication page.");
  }

  const declaredLength = Number(response.headers.get("content-length") || 0);
  if (declaredLength > MAX_PREVIEW_BYTES) {
    throw new Error("The HTML attachment is larger than the 8 MB preview limit.");
  }

  const bytes = await response.arrayBuffer();
  if (bytes.byteLength > MAX_PREVIEW_BYTES) {
    throw new Error("The HTML attachment is larger than the 8 MB preview limit.");
  }

  const contentType = response.headers.get("content-type") || "";
  const decoded = HtmlAttachmentDecoder.decodeHtml(bytes, contentType);

  return {
    html: decoded.html,
    charset: decoded.charset,
    charsetSource: decoded.charsetSource,
    title: filenameFromDisposition(response.headers.get("content-disposition")) ||
      filenameFromUrl(response.url) ||
      "attachment.html",
    sourceLabel: new URL(response.url).hostname,
  };
}

async function extractHtmlFromFrame(tabId, frameId) {
  const target = { tabId };
  if (Number.isInteger(frameId)) {
    target.frameIds = [frameId];
  }

  const results = await extensionApi.scripting.executeScript({
    target,
    func: () => {
      const looksLikeHtmlSource = (value) =>
        /^\s*(?:<!doctype\s+html|<html(?:\s|>)|<head(?:\s|>)|<body(?:\s|>)|<!--|<[a-z][^>]*>)/i.test(value);

      const preElements = Array.from(document.querySelectorAll("pre"));
      const sourcePre = preElements
        .map((element) => element.textContent || "")
        .filter(looksLikeHtmlSource)
        .sort((left, right) => right.length - left.length)[0];

      const bodyText = document.body?.innerText || "";
      const sourceText = sourcePre || (looksLikeHtmlSource(bodyText) ? bodyText : "");

      if (sourceText) {
        return {
          html: sourceText,
          title: document.title || "attachment.html",
          sourceLabel: location.hostname,
        };
      }

      if (location.hostname.endsWith(".googleusercontent.com")) {
        return {
          html: document.documentElement?.outerHTML || "",
          title: document.title || "attachment.html",
          sourceLabel: location.hostname,
        };
      }

      return null;
    },
  });

  const attachment = results[0]?.result;
  if (!attachment?.html) {
    throw new Error("No HTML source was found in the selected page or frame.");
  }
  return attachment;
}

function filenameFromDisposition(disposition) {
  if (!disposition) {
    return "";
  }

  const encoded = /filename\*\s*=\s*UTF-8''([^;]+)/i.exec(disposition)?.[1];
  if (encoded) {
    try {
      return sanitizeFilename(decodeURIComponent(encoded));
    } catch {
      return sanitizeFilename(encoded);
    }
  }

  const regular = /filename\s*=\s*(?:"([^"]+)"|([^;]+))/i.exec(disposition);
  return sanitizeFilename(regular?.[1] || regular?.[2] || "");
}

function filenameFromUrl(rawUrl) {
  try {
    return sanitizeFilename(decodeURIComponent(new URL(rawUrl).pathname.split("/").pop() || ""));
  } catch {
    return "";
  }
}

function sanitizeFilename(value) {
  return value.trim().replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_");
}

function validatePreviewSize(html) {
  if (new TextEncoder().encode(html).byteLength > MAX_PREVIEW_BYTES) {
    throw new Error("The HTML attachment is larger than the 8 MB preview limit.");
  }
}

async function openPreview(attachment, sourceTabId) {
  const id = crypto.randomUUID();
  const key = `${PREVIEW_KEY_PREFIX}${id}`;

  // Session storage keeps attachment contents in memory and clears them on browser restart.
  await extensionApi.storage.session.set({
    [key]: {
      ...attachment,
      createdAt: Date.now(),
    },
  });

  const viewerTab = await extensionApi.tabs.create({
    url: extensionApi.runtime.getURL(`viewer.html?id=${encodeURIComponent(id)}`),
  });
  if (viewerTab.id !== undefined && Number.isInteger(sourceTabId)) {
    await extensionApi.storage.session.set({
      [`${VIEWER_ORIGIN_KEY_PREFIX}${viewerTab.id}`]: {
        sourceTabId,
        createdAt: Date.now(),
      },
    });
  }
}

async function handleViewerTabClosed(viewerTabId) {
  const key = `${VIEWER_ORIGIN_KEY_PREFIX}${viewerTabId}`;
  const stored = await extensionApi.storage.session.get(key);
  const origin = stored[key];
  if (!Number.isInteger(origin?.sourceTabId)) {
    return;
  }

  await extensionApi.storage.session.remove(key);
  try {
    await closeGmailAttachmentPreview(origin.sourceTabId);
  } catch (error) {
    // The Gmail tab may already be closed or navigated away.
    console.debug("Gmail attachment preview cleanup was not needed", error);
  }
}

async function closeGmailAttachmentPreview(sourceTabId) {
  const results = await extensionApi.scripting.executeScript({
    target: { tabId: sourceTabId },
    world: "MAIN",
    func: () => {
      const visible = (element) => {
        const rect = element.getBoundingClientRect();
        const style = getComputedStyle(element);
        return rect.width > 0 && rect.height > 0 &&
          style.display !== "none" && style.visibility !== "hidden";
      };
      const largeOverlayAncestor = (element) => {
        let current = element;
        while (current && current !== document.body) {
          const rect = current.getBoundingClientRect();
          const style = getComputedStyle(current);
          const large = rect.width * rect.height > innerWidth * innerHeight * 0.25;
          if ((current.getAttribute("role") === "dialog" || style.position === "fixed") && large) {
            return current;
          }
          current = current.parentElement;
        }
        return null;
      };
      const labelOf = (element) => [
        element.getAttribute("aria-label"),
        element.getAttribute("data-tooltip"),
        element.getAttribute("title"),
      ].filter(Boolean).join(" ").trim();
      const closePattern = /^(?:close|close preview|close viewer|close attachment)$/i;
      const candidates = Array.from(document.querySelectorAll(
        "button[aria-label], [role='button'][aria-label], [data-tooltip], [title]",
      ))
        .filter(visible)
        .map((element) => ({
          element,
          label: labelOf(element),
          overlay: largeOverlayAncestor(element),
          rect: element.getBoundingClientRect(),
        }))
        .filter(({ label, overlay }) => closePattern.test(label) && overlay)
        .sort((left, right) => {
          const leftScore = left.rect.top + (innerWidth - left.rect.right);
          const rightScore = right.rect.top + (innerWidth - right.rect.right);
          return leftScore - rightScore;
        });

      const closeControl = candidates[0]?.element;
      if (closeControl) {
        closeControl.click();
        return { closed: true, method: "close-control" };
      }

      // Gmail also supports Escape for its full-screen attachment preview.
      document.dispatchEvent(new KeyboardEvent("keydown", {
        key: "Escape",
        code: "Escape",
        keyCode: 27,
        which: 27,
        bubbles: true,
        cancelable: true,
      }));
      return { closed: false, method: "escape-fallback" };
    },
  });

  return results[0]?.result || { closed: false, method: "no-result" };
}

async function openErrorPage(message) {
  await extensionApi.tabs.create({
    url: extensionApi.runtime.getURL(`viewer.html?error=${encodeURIComponent(message)}`),
  });
}
