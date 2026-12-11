const { spawn } = require('child_process');
const os = require('os');
const path = require('path');

async function test() {
  const tmpDir = path.join(os.tmpdir(), 'chrome-diag-' + Date.now());
  const chrome = spawn('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', [
    '--headless=new',
    '--remote-debugging-port=9222',
    '--disable-gpu',
    '--no-sandbox',
    '--user-data-dir=' + tmpDir
  ]);
  await new Promise(r => setTimeout(r, 1500));
  const targetsRes = await fetch('http://127.0.0.1:9222/json/list');
  let targets = await targetsRes.json();
  let target = targets.find(t => t.type === 'page');
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  let id = 1;
  const send = (m, p = {}) => new Promise(res => {
    const curId = id++;
    const handler = (e) => {
      const msg = JSON.parse(e.data);
      if (msg.id === curId) {
        ws.removeEventListener('message', handler);
        res(msg.result);
      }
    };
    ws.addEventListener('message', handler);
    ws.send(JSON.stringify({ id: curId, method: m, params: p }));
  });
  await new Promise(r => ws.onopen = r);
  await send('Page.enable');
  await send('Page.navigate', { url: 'http://localhost:3030' });
  await new Promise(r => setTimeout(r, 2000));
  const res = await send('Runtime.evaluate', {
    expression: `(() => {
      const m = document.getElementById('invoice-editor-modal');
      const cs = window.getComputedStyle(m);
      return {
        display: cs.display,
        visibility: cs.visibility,
        zIndex: cs.zIndex,
        position: cs.position,
        width: cs.width,
        height: cs.height,
        openAttr: m.hasAttribute('open'),
        windowWidth: window.innerWidth,
        windowHeight: window.innerHeight
      };
    })()`,
    returnByValue: true
  });
  console.log('Modal check:', res.result?.value);
  ws.close();
  chrome.kill();
}
test();
