# Vision Extension

Share a computer screen and ask questions about it from a browser on the same computer or a phone. The extension takes a screenshot when you request one.

## Start the server

Use Node.js 22 or later. For local analysis, start Ollama with a vision model installed. For ChatGPT, install the Codex CLI and sign in from the viewer.

```sh
cd server
npm ci
npm start
```

On Windows, `start.bat` starts Ollama and the server after setup.

## Share a screen

1. In Chromium, enable developer mode on the extensions page and load `extension/` unpacked. In Firefox, use `about:debugging` to load `extension-firefox/manifest.json` as a temporary add-on.
2. Click the extension and choose the screen to share. Keep the sharing tab open.
3. Open the local or phone link printed by the server. Select a model, enter a question and click **Capture screen**.

For a long document, click **Add page**, scroll and repeat for up to six pages. **Analyze pages** sends them together.

## Privacy

Use a trusted network. The phone link uses HTTP and contains an access token. Anyone with the link and network access can request screenshots and read history. Stop sharing when finished. Delete `server/.token` and restart the server to invalidate old links.

The server saves screenshots, questions and answers locally. **Hide all** only clears the view. **Delete history** removes saved results. Cloud models receive screenshots and context.

## Optional desktop overlay

Run `npm ci` and `npm start` in `overlay/`. Capture once in the viewer to set the model and question.

Hold **Ctrl + Shift** and press **H** to add a page or **G** to send the sequence. With no pages queued, **G** captures the current screen. **Y** and **O** scroll up and down. **M** moves the overlay to the pointer.
