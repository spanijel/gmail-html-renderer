const GmailHtmlContextCapture = (() => {
  const ATTRIBUTE_NAMES = [
    "download_url",
    "data-download-url",
    "data-url",
    "data-href",
    "href",
  ];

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

  function isPageLocalAttachmentUrl(rawUrl) {
    if (/^data:text\/html(?:;|,)/i.test(rawUrl || "")) {
      return true;
    }

    if (!/^blob:/i.test(rawUrl || "")) {
      return false;
    }

    return isAllowedAttachmentUrl(rawUrl.slice(5));
  }

  function parseDownloadAttribute(rawValue) {
    if (!rawValue) {
      return null;
    }

    let value = rawValue;
    try {
      value = decodeURIComponent(rawValue);
    } catch {
      // The attribute may already be decoded or contain a literal percent sign.
    }

    const urlIndex = value.search(/(?:blob:https:\/\/|https:\/\/|data:text\/html(?:;|,))/i);
    if (urlIndex < 0) {
      return null;
    }

    const url = value.slice(urlIndex).trim();
    if (!isAllowedAttachmentUrl(url) && !isPageLocalAttachmentUrl(url)) {
      return null;
    }

    const metadata = value.slice(0, urlIndex).replace(/:+$/, "").split(":");
    const mimeType = metadata.shift() || "";
    const title = metadata.join(":").trim();
    return { url, title, mimeType, pageLocal: isPageLocalAttachmentUrl(url) };
  }

  function htmlFilenameFromText(value) {
    const match = /(?:^|[\s(])([^\n\\/]{1,180}?\.x?html?)(?=$|[\s)])/i.exec(value || "");
    return match?.[1]?.trim().replace(/^(?:download|open|attachment)\s+/i, "") || "";
  }

  function attachmentFromElement(element) {
    if (!element?.getAttribute) {
      return null;
    }

    const nearbyText = element.textContent || element.getAttribute("aria-label") || "";
    const fallbackTitle =
      element.getAttribute("download") ||
      htmlFilenameFromText(nearbyText) ||
      htmlFilenameFromText(element.getAttribute("title")) ||
      htmlFilenameFromText(element.getAttribute("aria-label"));

    for (const attributeName of ATTRIBUTE_NAMES) {
      const rawValue = element.getAttribute(attributeName) ||
        (attributeName === "href" && typeof element.href === "string" ? element.href : "");
      if (!rawValue) {
        continue;
      }

      if (attributeName.includes("download")) {
        const parsed = parseDownloadAttribute(rawValue);
        if (parsed) {
          return {
            ...(parsed.pageLocal ? { pageFetchUrl: parsed.url } : { attachmentUrl: parsed.url }),
            title: parsed.title || fallbackTitle || "attachment.html",
            isHtml: parsed.mimeType.toLowerCase() === "text/html" ||
              /\.x?html?$/i.test(parsed.title || fallbackTitle),
          };
        }
      }

      let url;
      try {
        url = new URL(rawValue, location.href).href;
      } catch {
        continue;
      }

      if (!isAllowedAttachmentUrl(url) && !isPageLocalAttachmentUrl(url)) {
        continue;
      }

      const parsedUrl = new URL(url);
      const hasAttachmentHint =
        /(?:attid|realattid|disp|view=att|attachment)/i.test(`${parsedUrl.pathname}${parsedUrl.search}`) ||
        /\.x?html?$/i.test(fallbackTitle);
      if (hasAttachmentHint) {
        return {
          ...(isPageLocalAttachmentUrl(url) ? { pageFetchUrl: url } : { attachmentUrl: url }),
          title: fallbackTitle || "attachment.html",
          isHtml: /\.x?html?$/i.test(fallbackTitle),
        };
      }
    }

    return null;
  }

  function findAttachment(target) {
    let node = target?.nodeType === Node.ELEMENT_NODE ? target : target?.parentElement;

    for (let depth = 0; node && depth < 9; depth += 1, node = node.parentElement) {
      const direct = attachmentFromElement(node);
      if (direct?.isHtml) {
        return direct;
      }

      const candidates = node.querySelectorAll?.(
        "[download_url], [data-download-url], [data-url], [data-href], a[href]",
      ) || [];
      let fallback = direct;
      for (const candidate of candidates) {
        const attachment = attachmentFromElement(candidate);
        if (attachment?.isHtml) {
          return attachment;
        }
        fallback ||= attachment;
      }

      if (fallback && depth < 4) {
        return fallback;
      }
      if (node === document.body) {
        break;
      }
    }

    return null;
  }

  function looksLikeHtmlSource(value) {
    return /^\s*(?:<!doctype\s+html|<html(?:\s|>)|<head(?:\s|>)|<body(?:\s|>)|<!--|<[a-z][^>]*>)/i.test(value || "");
  }

  function findHtmlSource(target) {
    const candidates = [];
    const sourceContainer = target?.closest?.("pre, code");
    if (sourceContainer) {
      candidates.push(sourceContainer);
    }

    let node = target?.nodeType === Node.ELEMENT_NODE ? target : target?.parentElement;
    for (let depth = 0; node && depth < 9; depth += 1, node = node.parentElement) {
      candidates.push(node);
      if (node === document.body) {
        break;
      }
    }

    return candidates
      .map((candidate) => candidate.textContent || "")
      .filter((text) => text.length >= 20 && looksLikeHtmlSource(text))
      .sort((left, right) => right.length - left.length)[0] || "";
  }

  function findDownloadActivator(target) {
    const element = target?.nodeType === Node.ELEMENT_NODE ? target : target?.parentElement;
    const attachmentContainer = element?.closest?.(".aQH");
    if (!attachmentContainer) {
      return null;
    }

    const title = htmlFilenameFromText(attachmentContainer?.textContent) ||
      "attachment.html";
    const candidates = Array.from(attachmentContainer.querySelectorAll(
      "[aria-label], [data-tooltip], [role='button'], .aQv, .aQw > *",
    ));

    const scored = candidates
      .map((candidate) => {
        const accessibleText = [
          candidate.getAttribute?.("aria-label"),
          candidate.getAttribute?.("data-tooltip"),
          candidate.getAttribute?.("title"),
        ].filter(Boolean).join(" ").toLowerCase();
        if (/add.*drive|save.*drive|preview|open/.test(accessibleText)) {
          return { candidate, score: -1 };
        }
        if (/download attachment/.test(accessibleText)) {
          return { candidate, score: 100 };
        }
        if (/download/.test(accessibleText)) {
          return { candidate, score: 90 };
        }
        if (candidate.classList?.contains("aQv")) {
          return { candidate, score: 70 };
        }
        if (candidate.parentElement?.classList?.contains("aQw") &&
            candidate === candidate.parentElement.firstElementChild) {
          return { candidate, score: 50 };
        }
        return { candidate, score: 0 };
      })
      .filter(({ score }) => score > 0)
      .sort((left, right) => right.score - left.score);

    const control = scored[0]?.candidate || null;
    const activator = control?.closest?.("[role='button'], a") || control;

    return activator ? { element: activator, title } : null;
  }

  function findPreviewActivator(target) {
    const element = target?.nodeType === Node.ELEMENT_NODE ? target : target?.parentElement;
    const attachmentContainer = element?.closest?.(".aQH");
    const activator = element?.closest?.("a.aQy[role]") ||
      attachmentContainer?.querySelector?.("a.aQy[role]");
    if (!activator) {
      return null;
    }

    const title = htmlFilenameFromText(attachmentContainer?.textContent) ||
      htmlFilenameFromText(activator.textContent) ||
      "attachment.html";
    return { element: activator, title };
  }

  function describeTarget(target) {
    const parts = [];
    let node = target?.nodeType === Node.ELEMENT_NODE ? target : target?.parentElement;

    for (let depth = 0; node && depth < 7; depth += 1, node = node.parentElement) {
      const tag = node.tagName?.toLowerCase() || "unknown";
      const classes = Array.from(node.classList || []).slice(0, 3).join(".");
      const relevantAttributes = Array.from(node.attributes || [])
        .map((attribute) => attribute.name)
        .filter((name) => /(?:download|href|url|role|aria)/i.test(name))
        .slice(0, 5)
        .join(",");
      parts.push(`${tag}${classes ? `.${classes}` : ""}${relevantAttributes ? `[${relevantAttributes}]` : ""}`);
      if (node === document.body) {
        break;
      }
    }

    return parts.join(" > ");
  }

  async function fetchPageLocalAttachment(url, title) {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`Page-local attachment returned HTTP ${response.status}.`);
    }

    const bytes = await response.arrayBuffer();
    if (bytes.byteLength > 8 * 1024 * 1024) {
      throw new Error("The HTML attachment is larger than the 8 MB preview limit.");
    }

    const contentType = response.headers.get("content-type") || "";
    const decoded = HtmlAttachmentDecoder.decodeHtml(bytes, contentType);

    return {
      html: decoded.html,
      charset: decoded.charset,
      charsetSource: decoded.charsetSource,
      title: title || "attachment.html",
      sourceLabel: location.hostname,
    };
  }

  return {
    attachmentFromElement,
    describeTarget,
    fetchPageLocalAttachment,
    findAttachment,
    findHtmlSource,
    findDownloadActivator,
    findPreviewActivator,
    htmlFilenameFromText,
    isAllowedAttachmentUrl,
    isPageLocalAttachmentUrl,
    parseDownloadAttribute,
  };
})();

globalThis.GmailHtmlContextCapture = GmailHtmlContextCapture;

if (typeof document !== "undefined") {
  const extensionApi = globalThis.browser ?? globalThis.chrome;
  let lastContextTarget = null;
  let lastContextTimestamp = 0;

  document.addEventListener(
    "contextmenu",
    (event) => {
      lastContextTarget = event.composedPath?.()[0] || event.target;
      lastContextTimestamp = Date.now();
    },
    true,
  );

  extensionApi.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    const supportedMessage =
      message?.type === "gmail-html-renderer:get-context-target" ||
      message?.type === "gmail-html-renderer:mark-preview" ||
      message?.type === "gmail-html-renderer:fetch-page-local";
    if (!supportedMessage) {
      return false;
    }

    if (message.type === "gmail-html-renderer:fetch-page-local") {
      if (!GmailHtmlContextCapture.isPageLocalAttachmentUrl(message.url)) {
        sendResponse({ diagnostic: "Firefox did not provide a trusted Gmail blob URL." });
        return false;
      }
      void GmailHtmlContextCapture.fetchPageLocalAttachment(message.url, message.title)
        .then(sendResponse)
        .catch((error) => sendResponse({ diagnostic: error.message }));
      return true;
    }

    if (!lastContextTarget || Date.now() - lastContextTimestamp > 30_000) {
      sendResponse({ diagnostic: "No recent context-click target was recorded in this frame." });
      return false;
    }

    if (message.type === "gmail-html-renderer:mark-preview") {
      const activator = GmailHtmlContextCapture.findPreviewActivator(lastContextTarget);
      if (!activator) {
        sendResponse({
          activated: false,
          diagnostic: GmailHtmlContextCapture.describeTarget(lastContextTarget),
        });
        return false;
      }

      const marker = `target-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      activator.element.setAttribute("data-gmail-html-renderer-preview", marker);
      sendResponse({
        activated: true,
        marker,
        title: activator.title,
        diagnostic: GmailHtmlContextCapture.describeTarget(activator.element),
      });
      return false;
    }

    const attachment = GmailHtmlContextCapture.findAttachment(lastContextTarget);
    if (attachment) {
      if (attachment.pageFetchUrl) {
        void GmailHtmlContextCapture.fetchPageLocalAttachment(
          attachment.pageFetchUrl,
          attachment.title,
        )
          .then(sendResponse)
          .catch((error) => sendResponse({
            diagnostic: `${GmailHtmlContextCapture.describeTarget(lastContextTarget)}; ${error.message}`,
          }));
        return true;
      }
      sendResponse(attachment);
      return false;
    }

    const html = GmailHtmlContextCapture.findHtmlSource(lastContextTarget);
    if (html) {
      sendResponse({
        html,
        title: document.title || "attachment.html",
        sourceLabel: location.hostname,
      });
      return false;
    }

    const element = lastContextTarget?.nodeType === Node.ELEMENT_NODE
      ? lastContextTarget
      : lastContextTarget?.parentElement;
    const attachmentContainer = element?.closest?.(".aQH");
    const previewActivator = GmailHtmlContextCapture.findPreviewActivator(lastContextTarget);
    sendResponse({
      activatePreview: Boolean(previewActivator),
      title: GmailHtmlContextCapture.htmlFilenameFromText(attachmentContainer?.textContent) || "attachment.html",
      diagnostic: GmailHtmlContextCapture.describeTarget(lastContextTarget),
    });
    return false;
  });
}
