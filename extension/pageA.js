(async function () {
  const statusText = document.getElementById('statusText');
  const statusDot = document.getElementById('statusDot');
  const retryBtn = document.getElementById('retryBtn');
  const video = document.getElementById('video');
  const canvas = document.getElementById('canvas');
  const ctx = canvas.getContext('2d');

  const SERVER_ORIGIN = 'http://127.0.0.1:8787';
  const WS_ORIGIN = 'ws://127.0.0.1:8787';

  let ws = null;
  let stream = null;

  function setStatus(text, live) {
    statusText.textContent = text;
    statusDot.classList.toggle('live', !!live);
  }

  async function getToken() {
    const res = await fetch(`${SERVER_ORIGIN}/token`);
    if (!res.ok) throw new Error('Cannot reach the local server. Run npm start in the server folder.');
    const data = await res.json();
    return data.token;
  }

  function requestDisplayStream() {
    if (typeof chrome !== 'undefined' && chrome.desktopCapture) {
      return new Promise((resolve, reject) => {
        chrome.desktopCapture.chooseDesktopMedia(['screen'], async (streamId) => {
          if (!streamId) {
            reject(new Error('Screen sharing canceled.'));
            return;
          }
          try {
            const s = await navigator.mediaDevices.getUserMedia({
              audio: false,
              video: {
                mandatory: {
                  chromeMediaSource: 'desktop',
                  chromeMediaSourceId: streamId
                }
              }
            });
            resolve(s);
          } catch (err) {
            reject(err);
          }
        });
      });
    }

    return navigator.mediaDevices.getDisplayMedia({
      video: { displaySurface: 'monitor' },
      audio: false
    });
  }

  async function startCapture() {
    try {
      stream = await requestDisplayStream();
      video.srcObject = stream;
      await video.play();
      stream.getVideoTracks()[0].addEventListener('ended', () => {
        setStatus('Screen sharing ended.', false);
        retryBtn.classList.remove('hidden');
        if (ws) ws.close();
      });
      retryBtn.classList.add('hidden');
      connectWS();
    } catch (err) {
      setStatus(err.message === 'Screen sharing canceled.' ? err.message : 'Capture failed: ' + err.message, false);
      retryBtn.classList.remove('hidden');
    }
  }

  const DEFAULT_MAX_DIM = 1600;
  const THUMB_DIM = 320;
  const MEMORY_DIM = 1024;

  function drawScaled(maxDim, mimeType, quality) {
    const w = video.videoWidth;
    const h = video.videoHeight;
    const scale = Math.min(1, maxDim / Math.max(w, h));
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL(mimeType, quality);
  }

  function grabFrame(maxDim) {

    return {

      image: drawScaled(maxDim || DEFAULT_MAX_DIM, 'image/png'),

      memory: drawScaled(MEMORY_DIM, 'image/jpeg', 0.9),
      thumb: drawScaled(THUMB_DIM, 'image/jpeg', 0.65)
    };
  }

  async function connectWS() {
    let token;
    try {
      token = await getToken();
    } catch (err) {
      setStatus(err.message, false);
      setTimeout(connectWS, 3000);
      return;
    }

    ws = new WebSocket(`${WS_ORIGIN}/ws?role=source&token=${encodeURIComponent(token)}`);

    ws.addEventListener('open', () => setStatus('Sharing screen · ready to capture', true));

    ws.addEventListener('close', () => {
      if (!stream || !stream.active) return;
      setStatus('Server disconnected. Reconnecting…', false);
      setTimeout(connectWS, 2000);
    });

    ws.addEventListener('error', () => ws.close());

    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.type === 'grab') {
        const { image, memory, thumb } = grabFrame(msg.maxDim);
        ws.send(JSON.stringify({ type: 'frame', id: msg.id, image, memory, thumb }));
      }
    });
  }

  setStatus('Select "Entire screen" in your browser…', false);
  startCapture();
  retryBtn.addEventListener('click', startCapture);
})();
