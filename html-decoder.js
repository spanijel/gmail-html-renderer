(function installHtmlAttachmentDecoder(global) {
  const SCAN_LIMIT = 16 * 1024;

  function charsetFromBom(bytes) {
    if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
      return "utf-8";
    }
    if (bytes[0] === 0xff && bytes[1] === 0xfe) {
      return "utf-16le";
    }
    if (bytes[0] === 0xfe && bytes[1] === 0xff) {
      return "utf-16be";
    }
    return "";
  }

  function charsetFromMeta(bytes) {
    const limit = Math.min(bytes.length, SCAN_LIMIT);
    let ascii = "";
    for (let offset = 0; offset < limit; offset += 1) {
      ascii += String.fromCharCode(bytes[offset]);
    }

    return /<meta\b[^>]*\bcharset\s*=\s*["']?\s*([a-z0-9._:-]+)/i.exec(ascii)?.[1] ||
      /<meta\b[^>]*\bcontent\s*=\s*["'][^"']*\bcharset\s*=\s*([a-z0-9._:-]+)/i.exec(ascii)?.[1] ||
      "";
  }

  function charsetFromContentType(contentType) {
    return /charset\s*=\s*["']?([^;"'\s]+)/i.exec(contentType || "")?.[1] || "";
  }

  function decodeWith(bytes, charset, fatal = false) {
    return new TextDecoder(charset, { fatal }).decode(bytes);
  }

  function decodeHtml(arrayBuffer, contentType = "") {
    const bytes = arrayBuffer instanceof Uint8Array
      ? arrayBuffer
      : new Uint8Array(arrayBuffer);
    const declarations = [
      [charsetFromBom(bytes), "BOM"],
      [charsetFromMeta(bytes), "HTML meta"],
      [charsetFromContentType(contentType), "HTTP header"],
    ];

    for (const [charset, source] of declarations) {
      if (!charset) {
        continue;
      }
      try {
        return { html: decodeWith(bytes, charset), charset, charsetSource: source };
      } catch {
        // Continue to a safe fallback if the declared label is unsupported.
      }
    }

    try {
      return {
        html: decodeWith(bytes, "utf-8", true),
        charset: "utf-8",
        charsetSource: "valid UTF-8",
      };
    } catch {
      const windows1255 = decodeWith(bytes, "windows-1255");
      if (/[\u0590-\u05ff]/.test(windows1255)) {
        return {
          html: windows1255,
          charset: "windows-1255",
          charsetSource: "Hebrew fallback",
        };
      }

      return {
        html: decodeWith(bytes, "windows-1252"),
        charset: "windows-1252",
        charsetSource: "legacy fallback",
      };
    }
  }

  global.HtmlAttachmentDecoder = {
    charsetFromBom,
    charsetFromContentType,
    charsetFromMeta,
    decodeHtml,
  };
})(globalThis);
