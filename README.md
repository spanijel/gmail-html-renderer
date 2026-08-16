# Gmail HTML Attachment Renderer

Gmail HTML Attachment Renderer adds a **Render HTML safely** context-menu item to Gmail. It opens an attached `.html` or `.htm` file as a formatted document instead of showing its source code.

The same extension is available for Firefox and Chrome.

## Downloads

| Browser | Package | Installation type |
| --- | --- | --- |
| Firefox | [gmail-html-renderer-firefox-1.1.9.zip](dist/gmail-html-renderer-firefox-1.1.9.zip) | Temporary add-on package |
| Chrome | [gmail-html-renderer-chrome-1.1.9.zip](dist/gmail-html-renderer-chrome-1.1.9.zip) | Extract and load unpacked |

## Features

- Adds **Render HTML safely** to the right-click menu in Gmail and Google-hosted attachment pages.
- Finds HTML attachments even when Gmail exposes only its JavaScript preview control rather than a normal download link.
- Renders the attachment in a separate sandboxed browser tab.
- Detects the HTTP charset, byte-order mark, and HTML `<meta charset>` declaration.
- Correctly handles valid UTF-8 and legacy Windows-1255 Hebrew HTML.
- Blocks scripts, forms, embedded frames, plug-ins, navigation, and remote content by default.
- Provides an optional **Allow remote images and styles** control while continuing to block scripts.
- Provides **Download original** from the rendered view.
- Closes Gmail's attachment preview when the rendered tab is closed.
- Stores attachment data only in browser session storage and removes it after the rendered tab reads it.

## Install in Firefox

1. Download [gmail-html-renderer-firefox-1.1.9.zip](dist/gmail-html-renderer-firefox-1.1.9.zip).
2. Open `about:debugging` in Firefox.
3. Select **This Firefox**.
4. Select **Load Temporary Add-on**.
5. Choose the downloaded ZIP file.
6. Reload any Gmail tab that was already open.

Firefox removes a temporary add-on when Firefox restarts. Permanent installation in regular Firefox requires a package signed by Mozilla.

## Install in Chrome

1. Download [gmail-html-renderer-chrome-1.1.9.zip](dist/gmail-html-renderer-chrome-1.1.9.zip).
2. Extract the ZIP into a permanent directory.
3. Open `chrome://extensions`.
4. Enable **Developer mode**.
5. Select **Load unpacked**.
6. Select the extracted directory containing `manifest.json`.
7. Reload any Gmail tab that was already open.

Do not delete the extracted directory while the extension is installed. Chrome loads the extension from that directory.

## Use it in Gmail

1. Open a Gmail message containing an HTML attachment.
2. Right-click the attachment name or attachment tile.
3. Select **Render HTML safely**. Chrome may place it inside the extension's submenu.
4. The formatted HTML opens in a new tab.
5. Close the rendered tab to return to the message and close Gmail's attachment preview.

If Gmail does not expose the attachment from the tile:

1. Click the attachment to open Gmail's source-code preview.
2. Right-click directly on the source text.
3. Select **Render HTML safely**.

Chrome Manifest V3 cannot cancel the Gmail preview request using the permission available to ordinary extensions. Gmail's source-code preview may therefore appear briefly before the rendered tab opens. It closes when you close the rendered tab.

## Safe rendering

The default viewer allows inline CSS and embedded `data:` images, but blocks remote resources and all active content. Enable **Allow remote images and styles** only when you trust the document. Remote resources can notify their server that the document was opened.

JavaScript-based interactive reports will not work because scripts are intentionally blocked. A standalone HTML attachment also cannot resolve CSS, images, or fonts sent as separate attachments.

The maximum supported HTML attachment size is 8 MB.

## Source layout

- `manifest.json` - Firefox Manifest V3 configuration.
- `manifest.chrome.json` - Chrome Manifest V3 configuration used by the packaging command.
- `background.js` and `context-capture.js` - Gmail attachment discovery and preview lifecycle.
- `html-decoder.js` - HTML charset detection and decoding.
- `viewer.html`, `viewer.js`, `viewer.css`, and `preview-policy.js` - sandboxed rendered view.
- `test/` - unit and manifest tests.
- `dist/` - ready-to-install Firefox and Chrome packages.

## Validate and package

Node.js and the `zip` command are required.

```bash
npm run check
npm test
npm run package
```

`npm run package` rebuilds both browser packages in `dist/`.
