const { spawn } = require('child_process');
const os = require('os');
const path = require('path');

async function inspect() {
  const tmpDir = path.join(os.tmpdir(), 'chrome-inspect-' + Date.now());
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
    if (!target) {
      const newRes = await fetch('http://127.0.0.1:9222/json/new', { method: 'PUT' });
      target = await newRes.json();
    }
    console.log('Target found:', target.webSocketDebuggerUrl);

    const ws = new WebSocket(target.webSocketDebuggerUrl);
    let msgId = 1;
    const callbacks = new Map();

    ws.onmessage = (event) => {
      const msg = JSON.parse(event.data);
      if (msg.method === 'Runtime.consoleAPICalled') {
        const text = msg.params.args.map(a => a.value || a.description).join(' ');
        console.log(`[BROWSER CONSOLE ${msg.params.type.toUpperCase()}]:`, text);
      } else if (msg.method === 'Runtime.exceptionThrown') {
        console.error('[BROWSER EXCEPTION]:', msg.params.exceptionDetails.text, msg.params.exceptionDetails.exception?.description);
      }
      if (msg.id && callbacks.has(msg.id)) {
        callbacks.get(msg.id)(msg.result);
        callbacks.delete(msg.id);
      }
    };

    function send(method, params = {}) {
      return new Promise((resolve) => {
        const id = msgId++;
        callbacks.set(id, resolve);
        ws.send(JSON.stringify({ id, method, params }));
      });
    }

    await new Promise(r => ws.onopen = r);
    await send('Runtime.enable');
    await send('Page.enable');
    await send('Page.navigate', { url: 'http://localhost:3030' });

    // Wait 3 seconds for page to load and run scripts
    await new Promise(r => setTimeout(r, 3000));

    // Evaluate inspection queries
    const evalRes = await send('Runtime.evaluate', {
      expression: `(() => {
        const loader = document.getElementById('app-init-loader');
        const authScreen = document.getElementById('auth-screen');
        const appContainer = document.querySelector('.app-container');
        const centerEl = document.elementFromPoint(window.innerWidth / 2, window.innerHeight / 2);
        const topEl = document.elementFromPoint(100, 100);
        
        return {
          loader: loader ? {
            display: getComputedStyle(loader).display,
            visibility: getComputedStyle(loader).visibility,
            opacity: getComputedStyle(loader).opacity,
            pointerEvents: getComputedStyle(loader).pointerEvents,
            zIndex: getComputedStyle(loader).zIndex
          } : null,
          authScreen: authScreen ? {
            display: getComputedStyle(authScreen).display,
            visibility: getComputedStyle(authScreen).visibility,
            opacity: getComputedStyle(authScreen).opacity,
            pointerEvents: getComputedStyle(authScreen).pointerEvents,
            zIndex: getComputedStyle(authScreen).zIndex
          } : null,
          appContainer: appContainer ? {
            display: getComputedStyle(appContainer).display,
            visibility: getComputedStyle(appContainer).visibility
          } : null,
          centerElement: centerEl ? {
            tag: centerEl.tagName,
            id: centerEl.id,
            className: centerEl.className
          } : null,
          topElement: topEl ? {
            tag: topEl.tagName,
            id: topEl.id,
            className: topEl.className
          } : null,
          bodyClasses: document.body.className,
          bodyOverflow: getComputedStyle(document.body).overflow,
          bodyPointerEvents: getComputedStyle(document.body).pointerEvents,
          openModals: Array.from(document.querySelectorAll('dialog[open], .glass-modal[open]')).map(d => d.id || d.className),
          visibleModalsWithoutOpen: Array.from(document.querySelectorAll('dialog:not([open])')).filter(d => getComputedStyle(d).display !== 'none').map(d => d.id || d.className),
          supabaseClientExists: !!window.supabaseClient,
          authStudioSession: window.authStudio?.session
        };
      })()`,
      returnByValue: true
    });

    console.log('\n--- BROWSER DOM & STYLE INSPECTION RESULT ---');
    console.log(JSON.stringify(evalRes.result?.value, null, 2));

    ws.close();
  } catch (err) {
    console.error('Inspection failed:', err);
  } finally {
    chrome.kill();
  }
}

inspect();
