const { spawn } = require('child_process');
const os = require('os');
const path = require('path');

async function testResponsive() {
  const tmpDir = path.join(os.tmpdir(), 'chrome-resp-' + Date.now());
  const chrome = spawn('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', [
    '--headless=new',
    '--remote-debugging-port=9222',
    '--disable-gpu',
    '--no-sandbox',
    '--user-data-dir=' + tmpDir
  ]);

  await new Promise(r => setTimeout(r, 1500));

  try {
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

    const widths = [1440, 1280, 1024, 768, 430, 390, 360];
    const results = [];

    for (const w of widths) {
      await send('Emulation.setDeviceMetricsOverride', {
        width: w,
        height: 800,
        deviceScaleFactor: 1,
        mobile: w <= 768
      });

      await new Promise(r => setTimeout(r, 300));

      const check = await send('Runtime.evaluate', {
        expression: `(() => {
          const docW = document.documentElement.scrollWidth;
          const bodyW = document.body.scrollWidth;
          const winW = window.innerWidth;
          const hasOverflow = docW > winW || bodyW > winW;
          
          // Find any overflowing elements
          const overflowEls = [];
          document.querySelectorAll('*').forEach(el => {
            if (el.offsetWidth > winW + 2) {
              overflowEls.push({
                tag: el.tagName,
                id: el.id,
                className: el.className,
                width: el.offsetWidth
              });
            }
          });

          return {
            winW,
            docW,
            bodyW,
            hasOverflow,
            overflowCount: overflowEls.length,
            overflowSamples: overflowEls.slice(0, 3)
          };
        })()`,
        returnByValue: true
      });

      results.push({ width: w, ...check.result?.value });
    }

    console.log('\n--- RESPONSIVE VIEWPORT HORIZONTAL OVERFLOW REPORT ---');
    console.table(results.map(r => ({
      'Tested Width': `${r.width}px`,
      'Window InnerWidth': `${r.winW}px`,
      'Doc ScrollWidth': `${r.docW}px`,
      'Horizontal Overflow?': r.hasOverflow ? 'FAIL ❌' : 'PASS ✅',
      'Overflow Elements': r.overflowCount
    })));

    ws.close();
  } catch (err) {
    console.error('Test failed:', err);
  } finally {
    chrome.kill();
  }
}

testResponsive();
