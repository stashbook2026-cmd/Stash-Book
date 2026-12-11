const { spawn } = require('child_process');
const os = require('os');
const path = require('path');

async function testClickability() {
  const tmpDir = path.join(os.tmpdir(), 'chrome-click-' + Date.now());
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
    await send('Runtime.enable');
    await send('Page.navigate', { url: 'http://localhost:3030' });
    await new Promise(r => setTimeout(r, 2000));

    // 1. Establish session in authStudio to enter the dashboard
    console.log('\n--- 1. ESTABLISHING SESSION & ENTERING DASHBOARD ---');
    const sessionRes = await send('Runtime.evaluate', {
      expression: `(async () => {
        window.authStudio.session = {
          isLoggedIn: true,
          id: 'usr_test_verification_01',
          email: 'founder@apexglobal.test',
          name: 'Apex Founder',
          role: 'OWNER',
          businessId: 'biz_apex_test',
          businessName: 'Apex Global Solutions'
        };
        window.authStudio.renderAuthenticatedUI();
        if (window.stashState) {
          window.stashState.state.company.name = 'Apex Global Solutions';
          window.stashState.triggerStateUpdate();
        }
        return {
          appContainerDisplay: getComputedStyle(document.querySelector('.app-container')).display,
          authScreenDisplay: getComputedStyle(document.getElementById('auth-screen')).display,
          loaderDisplay: getComputedStyle(document.getElementById('app-init-loader')).display
        };
      })()`,
      awaitPromise: true,
      returnByValue: true
    });
    console.log('UI Visibility Status:', sessionRes.result?.value);

    // Set Desktop 1440px Viewport for Desktop Clickability & Navigation
    await send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false
    });
    await new Promise(r => setTimeout(r, 400));

    // 2. Test document.elementFromPoint on Key Buttons & Elements
    console.log('\n--- 2. VERIFYING CLICK TARGETS WITH document.elementFromPoint ---');
    const clickTargetsRes = await send('Runtime.evaluate', {
      expression: `(() => {
        const tests = [
          { name: "Top Header Global Search Input", selector: "#global-search-input" },
          { name: "Sidebar Brand Header (Collapse Toggle)", selector: "#sidebar-brand-header" },
          { name: "Sidebar Dashboard Nav Link", selector: "a[data-view='dashboard']" },
          { name: "Sidebar Invoices Nav Link", selector: "a[data-view='invoices']" },
          { name: "Sidebar Customers Nav Link", selector: "a[data-view='customers']" },
          { name: "Sidebar Vendors Nav Link", selector: "a[data-view='vendors']" },
          { name: "Sidebar Expenses Nav Link", selector: "a[data-view='expenses']" },
          { name: "Sidebar Reports Nav Link", selector: "a[data-view='reports']" },
          { name: "Sidebar Settings Nav Link", selector: "a[data-view='settings']" },
          { name: "Dashboard Total Revenue KPI Card", selector: ".dash-kpi-card:nth-child(1)" },
          { name: "Dashboard Outstanding Receivables KPI Card", selector: ".dash-kpi-card:nth-child(2)" },
          { name: "Dashboard Operating Expenses KPI Card", selector: ".dash-kpi-card:nth-child(3)" },
          { name: "Dashboard Net Operating Profit KPI Card", selector: ".dash-kpi-card:nth-child(4)" }
        ];

        return tests.map(t => {
          const el = document.querySelector(t.selector);
          if (!el) return { name: t.name, found: false };

          const rect = el.getBoundingClientRect();
          const cx = rect.left + rect.width / 2;
          const cy = rect.top + rect.height / 2;

          const topHit = document.elementFromPoint(cx, cy);
          const isDirectTarget = topHit === el || el.contains(topHit);

          return {
            name: t.name,
            found: true,
            visible: rect.width > 0 && rect.height > 0,
            coordinates: \`\${Math.round(cx)},\${Math.round(cy)}\`,
            isClickable: isDirectTarget,
            hitElement: topHit ? \`<\${topHit.tagName.toLowerCase()} class="\${topHit.className}" id="\${topHit.id}">\` : null
          };
        });
      })()`,
      returnByValue: true
    });

    console.table(clickTargetsRes.result?.value.map(t => ({
      'Target Element': t.name,
      'Visible': t.visible ? 'YES ✅' : 'NO ❌',
      'Clickable (Top Hit)': t.isClickable ? 'PASS ✅' : 'FAIL ❌ (Blocked)',
      'Hit Target': t.hitElement
    })));

    // 3. Test Navigation Routing (Switch between all views)
    console.log('\n--- 3. TESTING MODULE NAVIGATION ROUTING ---');
    const views = ['invoices', 'estimates', 'clients', 'vendors', 'inventory', 'expenses', 'reports', 'settings', 'dashboard'];
    const navResults = [];

    for (const v of views) {
      const targetElId = 'view-' + (v === 'clients' ? 'customers' : v);
      const navTest = await send('Runtime.evaluate', {
        expression: `(() => {
          window.stashApp.switchView('${v}');
          const activeViewEl = document.getElementById('${targetElId}');
          const isVisible = activeViewEl ? getComputedStyle(activeViewEl).display !== 'none' : false;
          return {
            view: '${v}',
            currentView: window.stashApp.currentView,
            isVisible
          };
        })()`,
        returnByValue: true
      });
      if (navTest.exceptionDetails) {
        console.error(`Error navigating to view ${v}:`, navTest.exceptionDetails);
        navResults.push({ view: v, currentView: 'ERROR', isVisible: false });
      } else {
        navResults.push(navTest.result?.value || { view: v, currentView: 'UNKNOWN', isVisible: false });
      }
    }

    console.table(navResults.map(r => ({
      'Target View': r.view,
      'Active View State': r.currentView,
      'DOM Visible?': r.isVisible ? 'PASS ✅' : 'FAIL ❌'
    })));

    // 4. Test Modal Opening and Closing
    console.log('\n--- 4. TESTING MODAL DIALOG BEHAVIOUR ---');
    const modalTest = await send('Runtime.evaluate', {
      expression: `(() => {
        const modal = document.getElementById('invoice-editor-modal');
        if (!modal) return { success: false, reason: 'Modal not found' };

        modal.showModal();
        const openDisplay = getComputedStyle(modal).display;
        const isOpen = modal.hasAttribute('open');

        modal.close();
        const closedDisplay = getComputedStyle(modal).display;
        const isClosed = !modal.hasAttribute('open');

        return {
          isOpen,
          openDisplay,
          isClosed,
          closedDisplay,
          properlySuppressed: closedDisplay === 'none'
        };
      })()`,
      returnByValue: true
    });
    console.log('Modal Dialog Test Result:', modalTest.result?.value);

    // 5. Test Mobile Off-Canvas Sidebar
    console.log('\n--- 5. TESTING MOBILE SIDEBAR DRAWER & BACKDROP ---');
    await send('Emulation.setDeviceMetricsOverride', {
      width: 430,
      height: 850,
      deviceScaleFactor: 1,
      mobile: true
    });
    await new Promise(r => setTimeout(r, 300));

    const drawerTest = await send('Runtime.evaluate', {
      expression: `(() => {
        window.stashApp.openMobileDrawer();
        const sidebar = document.querySelector('.app-sidebar');
        const backdrop = document.getElementById('sidebar-backdrop');

        const openedSidebarClass = sidebar.className;
        const openedBackdropDisplay = getComputedStyle(backdrop).display;
        const bodyLocked = document.body.style.overflow === 'hidden';

        window.stashApp.closeMobileDrawer();
        const closedSidebarClass = sidebar.className;
        const closedBackdropDisplay = getComputedStyle(backdrop).display;
        const bodyUnlocked = document.body.style.overflow === '';

        return {
          openTest: {
            isMobileOpen: openedSidebarClass.includes('mobile-open'),
            backdropDisplay: openedBackdropDisplay,
            bodyScrollLocked: bodyLocked
          },
          closeTest: {
            isMobileClosed: !closedSidebarClass.includes('mobile-open'),
            backdropDisplay: closedBackdropDisplay,
            bodyScrollRestored: bodyUnlocked
          }
        };
      })()`,
      returnByValue: true
    });
    console.log('Mobile Drawer Test Result:', JSON.stringify(drawerTest.result?.value, null, 2));

    ws.close();
  } catch (err) {
    console.error('Clickability test failed:', err);
  } finally {
    chrome.kill();
  }
}

testClickability();
