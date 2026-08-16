const LOCAL_ONLY_POLICY = [
  "default-src 'none'",
  "img-src data: blob:",
  "style-src 'unsafe-inline' data:",
  "font-src data:",
  "media-src data: blob:",
  "object-src 'none'",
  "frame-src 'none'",
  "connect-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
].join("; ");

const REMOTE_ASSETS_POLICY = [
  "default-src 'none'",
  "img-src https: data: blob:",
  "style-src 'unsafe-inline' https: data:",
  "font-src https: data:",
  "media-src https: data: blob:",
  "object-src 'none'",
  "frame-src 'none'",
  "connect-src 'none'",
  "script-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
].join("; ");

export function buildPreviewDocument(html, allowRemoteAssets = false) {
  const policy = allowRemoteAssets ? REMOTE_ASSETS_POLICY : LOCAL_ONLY_POLICY;
  const meta = `<meta http-equiv="Content-Security-Policy" content="${policy}">`;

  if (/<head(?:\s[^>]*)?>/i.test(html)) {
    return html.replace(/<head(?:\s[^>]*)?>/i, (head) => `${head}${meta}`);
  }

  if (/<html(?:\s[^>]*)?>/i.test(html)) {
    return html.replace(/<html(?:\s[^>]*)?>/i, (root) => `${root}<head>${meta}</head>`);
  }

  if (/<body(?:\s[^>]*)?>/i.test(html)) {
    return html.replace(/<body(?:\s[^>]*)?>/i, (body) => `<head>${meta}</head>${body}`);
  }

  return `<!doctype html><html><head>${meta}</head><body>${html}</body></html>`;
}

export function normalizeDownloadName(title) {
  const base = (title || "attachment.html")
    .trim()
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_");
  return /\.html?$/i.test(base) ? base : `${base}.html`;
}
