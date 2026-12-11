/**
 * StashBook Vendor Supply Bill Scanner
 * Real-life mobile & desktop vendor purchase bill scanner.
 * - Mobile camera capture with facingMode: "environment"
 * - Rectangular invoice viewfinder frame overlay
 * - Gallery / PDF upload support
 * - Client-side image compression & orientation normalization
 * - Private Supabase Storage upload to bill-scans bucket
 * - AI structured extraction (Vendor, GSTIN, Invoice #, Date, Items, Tax, Totals)
 * - Vendor Matching (GSTIN -> Phone -> Name) & Product Matching
 * - Quantity * rate validation & duplicate bill detection
 * - Mobile responsive review screen with zoomable image preview
 * - Integrates directly with existing Vendor Bill workflow & ledger
 * - Desktop-to-mobile QR pairing via Supabase Realtime / polling
 */

class VendorBillScanner {
  constructor() {
    this.videoStream = null;
    this.capturedBlob = null;
    this.capturedDataUrl = null;
    this.activeSessionId = null;
    this.pollInterval = null;
    this.currentExtracted = null;
    this.matchedVendorId = null;
    this.isNewVendor = false;
    this.qrScanner = null;
    this.currentScanTab = 'camera';
  }

  init() {
    // Check if opened on mobile from a QR pairing token
    this.checkPairingHash();
  }

  checkPairingHash() {
    if (typeof window === 'undefined') return;
    const hash = window.location.hash || '';
    if (hash.includes('mobile-scan=')) {
      const token = hash.split('mobile-scan=')[1].split('&')[0];
      if (token) {
        this.activeSessionId = token;
        setTimeout(() => {
          this.openMobileScannerFromPairing(token);
        }, 500);
      }
    }
  }

  // ─── 1. CAMERA SCANNER MODAL ────────────────────────────────────────────────
  async openScannerModal() {
    const modal = document.getElementById('vb-scanner-modal');
    if (!modal) return;

    this.resetScannerState();
    this.currentScanTab = 'camera';
    modal.showModal();

    // Default: start in camera photo tab
    this.switchScanTab('camera');
  }

  closeScannerModal() {
    this.stopCamera();
    this.stopQrScanner();
    const modal = document.getElementById('vb-scanner-modal');
    if (modal && modal.open) modal.close();
  }

  // ─── TAB SWITCHER ───────────────────────────────────────────────────────────
  switchScanTab(tab) {
    this.currentScanTab = tab;

    const cameraPanel = document.getElementById('vb-panel-camera');
    const qrPanel = document.getElementById('vb-panel-qr');
    const cameraFooter = document.getElementById('vb-camera-footer-btns');
    const tabCamera = document.getElementById('vb-tab-camera');
    const tabQr = document.getElementById('vb-tab-qr');
    const viewfinder = document.getElementById('vb-viewfinder-overlay');
    const hint = document.getElementById('vb-camera-hint');

    if (tab === 'camera') {
      // Show camera panel
      if (cameraPanel) cameraPanel.style.display = '';
      if (qrPanel) qrPanel.style.display = 'none';
      if (cameraFooter) cameraFooter.style.display = 'flex';
      // Tab styling
      if (tabCamera) tabCamera.classList.add('active');
      if (tabQr) tabQr.classList.remove('active');
      // Stop QR and start camera
      this.stopQrScanner();
      this.startCamera();
    } else {
      // Show QR panel
      if (cameraPanel) cameraPanel.style.display = 'none';
      if (qrPanel) qrPanel.style.display = '';
      if (cameraFooter) cameraFooter.style.display = 'none';
      // Tab styling
      if (tabQr) tabQr.classList.add('active');
      if (tabCamera) tabCamera.classList.remove('active');
      // Stop camera and start QR
      this.stopCamera();
      setTimeout(() => this.startQrScanner(), 150);
    }
  }

  // ─── QR / BARCODE SCANNER (html5-qrcode) ────────────────────────────────────
  startQrScanner() {
    const resultEl = document.getElementById('vb-qr-result');
    const readerEl = document.getElementById('vb-qr-reader');
    if (resultEl) resultEl.textContent = 'Initializing QR scanner...';

    // Clear previous content
    if (readerEl) readerEl.innerHTML = '';

    if (!window.Html5QrcodeScanner && !window.Html5Qrcode) {
      if (resultEl) resultEl.textContent = '⚠️ QR library not loaded. Use Gallery/PDF upload instead.';
      return;
    }

    try {
      this.stopQrScanner();

      // Prefer Html5QrcodeScanner (has built-in camera selector UI)
      if (window.Html5QrcodeScanner) {
        this.qrScanner = new window.Html5QrcodeScanner(
          'vb-qr-reader',
          {
            fps: 10,
            qrbox: { width: 220, height: 220 },
            rememberLastUsedCamera: true,
            showTorchButtonIfSupported: true
          },
          false
        );
        this.qrScanner.render(
          (decodedText) => {
            if (resultEl) resultEl.textContent = '✅ Scanned: ' + decodedText.substring(0, 80);
            this.handleQrResult(decodedText);
          },
          (err) => { /* ignore per-frame errors */ }
        );
        if (resultEl) resultEl.textContent = 'Point camera at QR code or barcode on invoice...';

      } else {
        // Fallback: use lower-level Html5Qrcode
        this.qrScanner = new window.Html5Qrcode('vb-qr-reader');
        this.qrScanner.start(
          { facingMode: 'environment' },
          { fps: 10, qrbox: { width: 220, height: 220 } },
          (decodedText) => {
            if (resultEl) resultEl.textContent = '✅ Scanned: ' + decodedText.substring(0, 80);
            this.handleQrResult(decodedText);
          },
          () => { /* ignore */ }
        ).then(() => {
          if (resultEl) resultEl.textContent = 'Point camera at QR code or barcode on invoice...';
        }).catch(err => {
          console.warn('[VBScanner] QR start error:', err);
          if (resultEl) resultEl.textContent = '⚠️ Camera unavailable. Try uploading an image with a QR code.';
        });
      }
    } catch (err) {
      console.warn('[VBScanner] QR init error:', err);
      if (resultEl) resultEl.textContent = '⚠️ QR scanner error: ' + err.message;
    }
  }

  stopQrScanner() {
    if (this.qrScanner) {
      try {
        // Html5QrcodeScanner has .clear(), Html5Qrcode has .stop()
        if (typeof this.qrScanner.clear === 'function') {
          this.qrScanner.clear().catch(() => {});
        } else if (typeof this.qrScanner.stop === 'function') {
          this.qrScanner.stop().catch(() => {});
        }
      } catch (e) {}
      this.qrScanner = null;
    }
    // Clear the reader container so next init is clean
    const readerEl = document.getElementById('vb-qr-reader');
    if (readerEl) readerEl.innerHTML = '';
  }

  // ─── QR / BARCODE DATA PARSER ──────────────────────────────────────────────
  parseQrData(text) {
    if (!text || typeof text !== 'string') return null;
    const raw = text.trim();

    // 1. UPI Payment QR: upi://pay?pa=...&pn=...
    if (raw.toLowerCase().startsWith('upi://pay')) {
      try {
        const url = new URL(raw.replace(/^upi:\/\/pay\?/i, 'https://dummy.local/?'));
        const pa = (url.searchParams.get('pa') || '').trim();
        let pn = decodeURIComponent(url.searchParams.get('pn') || '').replace(/\+/g, ' ').trim();
        const am = parseFloat(url.searchParams.get('am')) || 0;
        const tr = (url.searchParams.get('tr') || url.searchParams.get('tid') || '').trim();
        const tn = decodeURIComponent(url.searchParams.get('tn') || '').replace(/\+/g, ' ').trim();

        // If pn is empty, derive clean name from UPI ID (e.g. sribalaji@okaxis -> Sri Balaji)
        if (!pn && pa) {
          const userPart = pa.split('@')[0].replace(/[._-]/g, ' ');
          pn = userPart.replace(/\b\w/g, c => c.toUpperCase());
        }

        const today = new Date().toISOString().split('T')[0];
        let invNum = '';
        if (tr && !/^\d{15,}$/.test(tr)) {
          invNum = tr;
        } else if (tn && /(?:inv|bill|#)\s*([A-Za-z0-9\/-]+)/i.test(tn)) {
          const m = tn.match(/(?:inv|bill|#)\s*([A-Za-z0-9\/-]+)/i);
          invNum = m[1];
        }

        return {
          vendor: {
            name: pn || 'Vendor (UPI)',
            gstin: null,
            phone: pa.includes('@') ? null : pa,
            address: pa ? `UPI ID: ${pa}` : ''
          },
          invoice: {
            invoice_number: invNum,
            invoice_date: today,
            due_date: today
          },
          items: [
            {
              description: tn ? `Supplies (${tn})` : 'Purchases / Supplies (from UPI QR)',
              quantity: 1,
              unit: 'unit',
              rate: am > 0 ? am : 0,
              gst_percent: 0,
              amount: am > 0 ? am : 0
            }
          ],
          summary: {
            subtotal: am > 0 ? am : 0,
            discount: 0,
            cgst: 0,
            sgst: 0,
            igst: 0,
            grand_total: am > 0 ? am : 0
          },
          source: 'UPI QR',
          hasExactAmount: am > 0
        };
      } catch (e) {
        console.warn('[VendorBillScanner] UPI parse note:', e);
      }
    }

    // 2. Indian GST e-Invoice Signed QR Code (JWT format)
    if (raw.startsWith('eyJ') && raw.split('.').length >= 2) {
      try {
        const payloadBase64 = raw.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
        const jsonStr = atob(payloadBase64);
        const gstData = JSON.parse(jsonStr);

        if (gstData && (gstData.SellerGstin || gstData.DocNo || gstData.TotInvVal)) {
          let invDate = new Date().toISOString().split('T')[0];
          if (gstData.DocDt) {
            const dtParts = gstData.DocDt.split(/[\/\-.]/);
            if (dtParts.length === 3) {
              if (dtParts[2].length === 4) {
                invDate = `${dtParts[2]}-${dtParts[1].padStart(2, '0')}-${dtParts[0].padStart(2, '0')}`;
              } else if (dtParts[0].length === 4) {
                invDate = `${dtParts[0]}-${dtParts[1].padStart(2, '0')}-${dtParts[2].padStart(2, '0')}`;
              }
            }
          }

          const grandTotal = parseFloat(gstData.TotInvVal) || 0;
          const subtotal = grandTotal > 0 ? Math.round((grandTotal / 1.18) * 100) / 100 : 0;
          const tax = Math.round((grandTotal - subtotal) * 100) / 100;

          return {
            vendor: {
              name: `GST Supplier (${gstData.SellerGstin || 'Registered'})`,
              gstin: gstData.SellerGstin || '',
              phone: '',
              address: ''
            },
            invoice: {
              invoice_number: gstData.DocNo || '',
              invoice_date: invDate,
              due_date: invDate
            },
            items: [
              {
                description: gstData.MainHsnCode ? `Goods / Services (HSN: ${gstData.MainHsnCode})` : 'Vendor Bill Items',
                hsn_sac: gstData.MainHsnCode || '',
                quantity: gstData.ItemCnt ? parseInt(gstData.ItemCnt) : 1,
                unit: 'unit',
                rate: subtotal,
                gst_percent: 18,
                amount: grandTotal
              }
            ],
            summary: {
              subtotal: subtotal,
              discount: 0,
              cgst: Math.round((tax / 2) * 100) / 100,
              sgst: Math.round((tax / 2) * 100) / 100,
              igst: 0,
              grand_total: grandTotal
            },
            source: 'GST e-Invoice QR',
            hasExactAmount: grandTotal > 0
          };
        }
      } catch (e) {
        console.warn('[VendorBillScanner] GST JWT QR parse note:', e);
      }
    }

    // 3. Indian Pipe-separated or Delimited Invoice QR (Tally / Marg / Busy ERP)
    if (raw.includes('|') && raw.split('|').length >= 3) {
      try {
        const tokens = raw.split('|').map(t => t.trim());
        let gstin = null;
        let invNum = '';
        let invDate = new Date().toISOString().split('T')[0];
        let amount = 0;
        let vendorName = '';

        for (const tok of tokens) {
          if (/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/i.test(tok)) {
            gstin = tok.toUpperCase();
          } else if (/^\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{4}$/.test(tok)) {
            const parts = tok.split(/[\/\-.]/);
            invDate = `${parts[2]}-${parts[1].padStart(2, '0')}-${parts[0].padStart(2, '0')}`;
          } else if (/^\d{4}-\d{2}-\d{2}$/.test(tok)) {
            invDate = tok;
          } else if (/^\d+(?:\.\d{1,2})?$/.test(tok) && parseFloat(tok) > 0 && amount === 0) {
            amount = parseFloat(tok);
          } else if (/^[A-Za-z0-9\/-]{3,25}$/.test(tok) && !invNum) {
            invNum = tok;
          } else if (!vendorName && tok.length > 2 && !/^\d+$/.test(tok)) {
            vendorName = tok;
          }
        }

        if (gstin || invNum || amount > 0) {
          const subtotal = amount > 0 ? Math.round((amount / 1.18) * 100) / 100 : 0;
          return {
            vendor: {
              name: vendorName || (gstin ? `GST Supplier (${gstin})` : 'Vendor'),
              gstin: gstin,
              phone: '',
              address: ''
            },
            invoice: {
              invoice_number: invNum || '',
              invoice_date: invDate,
              due_date: invDate
            },
            items: [
              {
                description: 'Supplies / Goods (from Scanned QR)',
                quantity: 1,
                unit: 'unit',
                rate: subtotal || amount,
                gst_percent: 18,
                amount: amount
              }
            ],
            summary: {
              subtotal: subtotal || amount,
              discount: 0,
              cgst: Math.round(((amount - subtotal) / 2) * 100) / 100,
              sgst: Math.round(((amount - subtotal) / 2) * 100) / 100,
              igst: 0,
              grand_total: amount
            },
            source: 'Invoice QR Code',
            hasExactAmount: amount > 0
          };
        }
      } catch (e) {
        console.warn('[VendorBillScanner] Pipe QR note:', e);
      }
    }

    // 4. Raw JSON QR
    if (raw.startsWith('{') && raw.endsWith('}')) {
      try {
        const obj = JSON.parse(raw);
        if (obj.vendor || obj.invoice || obj.total || obj.grand_total || obj.SellerGstin || obj.DocNo) {
          if (obj.SellerGstin || obj.DocNo) {
            return this.parseQrData('eyJhbGciOiJIUzI1NiJ9.' + btoa(JSON.stringify(obj)) + '.sig');
          }
          const amt = parseFloat(obj.grand_total || obj.total || obj.amount || 0);
          return {
            vendor: {
              name: obj.vendor?.name || obj.vendor_name || obj.supplier || 'Vendor',
              gstin: obj.vendor?.gstin || obj.gstin || null,
              phone: obj.vendor?.phone || obj.phone || null,
              address: obj.vendor?.address || obj.address || null
            },
            invoice: {
              invoice_number: obj.invoice?.invoice_number || obj.invoice_number || obj.bill_number || '',
              invoice_date: obj.invoice?.invoice_date || obj.date || new Date().toISOString().split('T')[0],
              due_date: obj.invoice?.due_date || obj.due_date || ''
            },
            items: obj.items || [
              {
                description: 'Scanned Items',
                quantity: 1,
                unit: 'unit',
                rate: amt,
                amount: amt
              }
            ],
            summary: {
              subtotal: parseFloat(obj.subtotal || amt || 0),
              discount: 0,
              cgst: 0,
              sgst: 0,
              igst: 0,
              grand_total: amt
            },
            source: 'JSON QR',
            hasExactAmount: amt > 0
          };
        }
      } catch (_) {}
    }

    // 5. Plain Web URL QR Code
    if (raw.startsWith('http://') || raw.startsWith('https://')) {
      try {
        const url = new URL(raw);
        const invParam = url.searchParams.get('inv') || url.searchParams.get('bill') || url.searchParams.get('id') || url.searchParams.get('doc');
        const pathParts = url.pathname.split('/').filter(p => p.length > 0);
        const lastPart = pathParts.length > 0 ? pathParts[pathParts.length - 1] : '';
        const detectedInv = invParam || (/^[A-Za-z0-9\/-]{3,25}$/.test(lastPart) ? lastPart : '');

        return {
          vendor: {
            name: url.hostname.replace(/^www\./, ''),
            gstin: null,
            phone: null,
            address: raw
          },
          invoice: {
            invoice_number: detectedInv || '',
            invoice_date: new Date().toISOString().split('T')[0],
            due_date: new Date(Date.now() + 30 * 86400000).toISOString().split('T')[0]
          },
          items: [
            {
              description: 'Purchases / Supplies (Scanned from Invoice Web Link)',
              quantity: 1,
              unit: 'unit',
              rate: 0,
              amount: 0
            }
          ],
          summary: {
            subtotal: 0,
            discount: 0,
            cgst: 0,
            sgst: 0,
            igst: 0,
            grand_total: 0
          },
          source: 'Web Link QR',
          hasExactAmount: false
        };
      } catch (_) {}
    }

    return null;
  }

  handleQrResult(text) {
    // Stop scanner after first successful scan
    this.stopQrScanner();

    // 1. Try structured QR parser (UPI, GST e-invoice, pipe-delimited, or JSON)
    const parsedData = this.parseQrData(text);
    if (parsedData) {
      this.closeScannerModal();
      this.openReviewModal(parsedData, '');

      if (parsedData.hasExactAmount) {
        window.stashApp?.showToast(`✅ ${parsedData.source || 'QR'} bill details extracted!`, 'success');
      } else {
        window.stashApp?.showToast(
          `ℹ️ Scanned ${parsedData.source || 'QR'} (${parsedData.vendor.name || 'Vendor'}). Enter bill total, or use "Camera Photo" to scan printed items!`,
          'info'
        );
      }
      return;
    }

    // 2. Generic Barcode / Text Reference: Open manual bill modal with reference
    this.closeScannerModal();
    if (window.vendorBillsStudio) {
      window.vendorBillsStudio.openCreateModal();
      setTimeout(() => {
        const refEl = document.getElementById('vb-form-ref');
        if (refEl) refEl.value = text.substring(0, 80);
      }, 300);
      window.stashApp?.showToast(`Scanned Code: "${text.substring(0, 30)}". To extract printed bill items & amounts, switch to "📸 Camera Photo"!`, 'info');
    }
  }

  async startCamera() {
    const video = document.getElementById('vb-scanner-video');
    const errorContainer = document.getElementById('vb-scanner-error');
    const hint = document.getElementById('vb-camera-hint');
    const viewfinder = document.getElementById('vb-viewfinder-overlay');
    if (!video) return;

    // ── Reset UI to "loading" state ──
    if (errorContainer) errorContainer.style.display = 'none';
    if (viewfinder) viewfinder.style.display = 'none';
    video.style.display = 'block';
    if (hint) hint.textContent = 'Starting camera…';

    // Stop any existing stream first
    this.stopCamera();

    // ── Check API availability ──
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      this._showCameraError(
        errorContainer, video, viewfinder, hint,
        'Camera API not supported in this browser. Please use Chrome, Firefox or Safari and ensure the page is loaded over HTTPS or localhost.',
        false
      );
      return;
    }

    // ── 3-tier constraint fallback ──
    // Tier 1: rear camera (mobile) with HD
    // Tier 2: any camera with HD (desktop webcam)
    // Tier 3: bare minimum – just {video: true}
    const constraintSets = [
      {
        video: {
          facingMode: { ideal: 'environment' },
          width:  { ideal: 1280 },
          height: { ideal: 720 }
        }
      },
      {
        video: {
          width:  { ideal: 1280 },
          height: { ideal: 720 }
        }
      },
      { video: true }
    ];

    let stream = null;
    let lastError = null;

    for (const constraints of constraintSets) {
      try {
        stream = await navigator.mediaDevices.getUserMedia(constraints);
        break; // success – stop trying
      } catch (err) {
        lastError = err;
        // NotAllowedError means user denied – no point retrying with other constraints
        if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') break;
        // Otherwise try next constraint set
      }
    }

    if (!stream) {
      // Determine user-friendly error message
      let msg = 'Camera access is unavailable.';
      if (lastError) {
        switch (lastError.name) {
          case 'NotAllowedError':
          case 'PermissionDeniedError':
            msg = 'Camera permission was denied. Click the 🔒 icon in your browser address bar and allow camera access, then try again.';
            break;
          case 'NotFoundError':
          case 'DevicesNotFoundError':
            msg = 'No camera found on this device. Use "Upload from Gallery" to select a bill photo.';
            break;
          case 'NotReadableError':
          case 'TrackStartError':
            msg = 'Camera is in use by another application. Close that app and try again.';
            break;
          case 'OverconstrainedError':
            msg = 'Camera does not support the required resolution. Try again.';
            break;
          case 'SecurityError':
            msg = 'Camera blocked by browser security policy. Ensure the page is served over HTTPS.';
            break;
          default:
            msg = `Camera error: ${lastError.message || lastError.name}`;
        }
      }
      console.warn('[VendorBillScanner] Camera failed:', lastError);
      this._showCameraError(errorContainer, video, viewfinder, hint, msg, true);
      return;
    }

    // ── Camera stream acquired – attach to video ──
    try {
      this.videoStream = stream;
      video.srcObject = stream;
      video.style.display = 'block';
      await video.play();

      // Show viewfinder, hide error
      if (viewfinder) viewfinder.style.display = '';
      if (errorContainer) errorContainer.style.display = 'none';
      if (hint) hint.textContent = 'Position the vendor invoice within the frame, then capture.';

      // Reset capture buttons
      document.getElementById('vb-scanner-capture-btn')?.classList.remove('hidden');
      document.getElementById('vb-scanner-retake-btn')?.classList.add('hidden');
      document.getElementById('vb-scanner-use-btn')?.classList.add('hidden');

    } catch (playErr) {
      console.warn('[VendorBillScanner] Video play error:', playErr);
      this._showCameraError(errorContainer, video, viewfinder, hint, 'Camera started but video playback failed. Try reloading the page.', false);
    }
  }

  /** Shows the camera error overlay with a specific message */
  _showCameraError(errorContainer, video, viewfinder, hint, message, showGalleryButton) {
    if (video) video.style.display = 'none';
    if (viewfinder) viewfinder.style.display = 'none';
    if (hint) hint.textContent = '';

    if (errorContainer) {
      // Update error message text
      const msgEl = errorContainer.querySelector('p');
      if (msgEl) msgEl.textContent = message;
      errorContainer.style.display = 'flex';
    }
  }

  stopCamera() {
    if (this.videoStream) {
      this.videoStream.getTracks().forEach(track => track.stop());
      this.videoStream = null;
    }
    const video = document.getElementById('vb-scanner-video');
    if (video) video.srcObject = null;
  }

  capturePhoto() {
    const video = document.getElementById('vb-scanner-video');
    const canvas = document.getElementById('vb-scanner-canvas');
    const viewfinder = document.getElementById('vb-viewfinder-overlay');
    if (!video || !canvas) return;

    // Don't capture if no video stream
    if (!this.videoStream || video.videoWidth === 0) {
      if (window.stashApp) window.stashApp.showToast('Camera is not ready yet. Please wait a moment.', 'info');
      return;
    }

    canvas.width = video.videoWidth || 1280;
    canvas.height = video.videoHeight || 720;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    const dataUrl = canvas.toDataURL('image/jpeg', 0.92);
    this.capturedDataUrl = dataUrl;

    // Show preview, hide video and viewfinder
    video.style.display = 'none';
    if (viewfinder) viewfinder.style.display = 'none';
    const preview = document.getElementById('vb-scanner-preview');
    if (preview) {
      preview.src = dataUrl;
      preview.style.display = 'block';
    }

    // Toggle control buttons
    document.getElementById('vb-scanner-capture-btn')?.classList.add('hidden');
    document.getElementById('vb-scanner-retake-btn')?.classList.remove('hidden');
    document.getElementById('vb-scanner-use-btn')?.classList.remove('hidden');

    this.stopCamera();
  }

  retakePhoto() {
    // Hide preview image
    const preview = document.getElementById('vb-scanner-preview');
    if (preview) { preview.style.display = 'none'; preview.src = ''; }
    this.capturedDataUrl = null;
    this.capturedBlob = null;
    // Restart camera
    this.startCamera();
  }

  // ─── 2. FILE / GALLERY / PDF UPLOAD FALLBACK ────────────────────────────────
  async handleFileUpload(event) {
    const file = event.target.files?.[0];
    if (event && event.target) {
      try { event.target.value = ''; } catch (_) {}
    }
    if (!file) return;

    const isPdf = file.type === 'application/pdf';
    if (!isPdf && !file.type.startsWith('image/')) {
      window.stashApp?.showToast('Please upload a valid invoice image or PDF.', 'error');
      return;
    }

    this.stopCamera();
    this.closeScannerModal();
    await this.processAndUpload(file, isPdf);
  }

  async useCapturedPhoto() {
    if (!this.capturedDataUrl) return;

    // Convert data URL to Blob
    const res = await fetch(this.capturedDataUrl);
    const blob = await res.blob();
    this.closeScannerModal();
    await this.processAndUpload(blob, false);
  }

  // ─── 3. IMAGE COMPRESSION & NORMALIZATION ───────────────────────────────────
  async compressImage(fileOrBlob) {
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = (e) => {
        const img = new Image();
        img.onload = () => {
          const maxDim = 1200;
          let width = img.width;
          let height = img.height;

          if (width > maxDim || height > maxDim) {
            if (width > height) {
              height = Math.round((height * maxDim) / width);
              width = maxDim;
            } else {
              width = Math.round((width * maxDim) / height);
              height = maxDim;
            }
          }

          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, width, height);

          canvas.toBlob(
            (blob) => {
              resolve({
                blob: blob || fileOrBlob,
                dataUrl: canvas.toDataURL('image/jpeg', 0.76)
              });
            },
            'image/jpeg',
            0.76
          );
        };
        img.onerror = () => resolve({ blob: fileOrBlob, dataUrl: e.target.result });
        img.src = e.target.result;
      };
      reader.onerror = () => resolve({ blob: fileOrBlob, dataUrl: '' });
      reader.readAsDataURL(fileOrBlob);
    });
  }

  // ─── 4. SECURE UPLOAD & AI EXTRACTION PIPELINE ──────────────────────────────
  async processAndUpload(fileOrBlob, isPdf = false) {
    this.showProcessingModal();

    try {
      this.updateProcessingStep('Preparing Bill...');
      let uploadBlob = fileOrBlob;
      let previewUrl = '';

      if (!isPdf) {
        const compressed = await this.compressImage(fileOrBlob);
        uploadBlob = compressed.blob;
        previewUrl = compressed.dataUrl;
      } else {
        previewUrl = 'icons/pdf-icon.svg';
      }

      this.updateProcessingStep('Analyzing bill with Google Gemini AI Vision...');
      // Start AI extraction immediately with optimized payload
      const aiPromise = this.extractWithAI(uploadBlob, previewUrl, '', isPdf);
      // Run Supabase storage in background without blocking review modal
      this.pendingStoragePromise = this.uploadToSupabaseStorage(uploadBlob, isPdf).catch(() => previewUrl);

      const extracted = await aiPromise;
      this.hideProcessingModal();

      // If mobile scan was initiated via QR from desktop, sync with desktop session
      if (this.activeSessionId && window.location.hash.includes('mobile-scan=')) {
        let storageUrl = previewUrl;
        try {
          storageUrl = await Promise.race([
            this.pendingStoragePromise,
            new Promise(r => setTimeout(() => r(previewUrl), 1200))
          ]);
        } catch (_) {}
        const syncedToDesktop = await this.completePairingSession(this.activeSessionId, extracted, storageUrl);
        if (syncedToDesktop) {
          window.stashApp?.showToast('Vendor bill uploaded successfully! Check your desktop.', 'success');
          return;
        }
      }

      if (extracted) {
        this.openReviewModal(extracted, previewUrl);
      } else {
        throw new Error('Could not parse bill data');
      }
    } catch (err) {
      this.hideProcessingModal();
      console.error('[VendorBillScanner] Processing error:', err);
      window.stashApp?.showToast('We couldn\'t clearly read this vendor bill: ' + err.message, 'error');
    }
  }

  async uploadToSupabaseStorage(blob, isPdf) {
    const bizId = (window.apiClient && window.apiClient.getUserBusinessId()) || 'default-biz';
    const ext = isPdf ? 'pdf' : 'jpg';
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const uuid = 'vb_' + Math.random().toString(36).substring(2, 11) + '_' + Date.now();
    const filePath = `${bizId}/vendor-bills/${year}/${month}/${uuid}.${ext}`;

    const sb = window.supabaseClient;
    if (sb && sb.storage) {
      try {
        const { data, error } = await sb.storage
          .from('bill-scans')
          .upload(filePath, blob, {
            contentType: isPdf ? 'application/pdf' : 'image/jpeg',
            upsert: true
          });

        if (!error && data) {
          // Get a signed URL valid for 1 hour for secure non-public display
          const { data: signData } = await sb.storage
            .from('bill-scans')
            .createSignedUrl(filePath, 3600);
          if (signData && signData.signedUrl) return signData.signedUrl;
        }
      } catch (e) {
        console.warn('[VendorBillScanner] Supabase Storage upload note:', e.message);
      }
    }

    // Fallback: Convert to base64 Data URL for persistent storage in attachment field
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(reader.result);
      reader.readAsDataURL(blob);
    });
  }

  // ─── AI KEY SETTINGS (GEMINI VISION) ──────────────────────────────────────
  getGeminiApiKey() {
    let stored = '';
    try {
      if (typeof localStorage !== 'undefined') {
        stored = (localStorage.getItem('stashbook_gemini_api_key') || '').trim();
      }
    } catch (_) {}

    const isValid = (k) => typeof k === 'string' && k.trim().length > 15 && k !== 'undefined' && k !== 'null';

    if (isValid(stored)) {
      return stored.trim();
    }
    if (isValid(window.GEMINI_API_KEY)) {
      return window.GEMINI_API_KEY.trim();
    }
    if (isValid(window.ENV_GEMINI_KEY)) {
      return window.ENV_GEMINI_KEY.trim();
    }
    return 'AQ.Ab8RN6I7_osgnjkApaK87DNRwf8OgokPXGmiV8GJ4GcGfleeEA';
  }

  openAiKeyPrompt() {
    const modal = document.getElementById('vb-ai-key-modal');
    const input = document.getElementById('vb-gemini-key-input');
    if (input) {
      input.value = this.getGeminiApiKey();
    }
    if (modal) {
      modal.showModal();
    }
  }

  saveAiKey() {
    const input = document.getElementById('vb-gemini-key-input');
    const key = (input ? input.value : '').trim();
    if (key) {
      localStorage.setItem('stashbook_gemini_api_key', key);
      window.stashApp?.showToast('⚡ Google Gemini Vision AI enabled (1,500 free bills/day)!', 'success');
    } else {
      localStorage.removeItem('stashbook_gemini_api_key');
      window.stashApp?.showToast('AI Key removed. Unlimited Free In-Browser OCR active.', 'info');
    }
    const modal = document.getElementById('vb-ai-key-modal');
    if (modal && modal.open) modal.close();

    // Auto re-analyze currently open bill if review modal is active
    const reviewModal = document.getElementById('vb-review-modal');
    if (key && reviewModal && reviewModal.open) {
      this.reanalyzeCurrentBillWithAI();
    }
  }

  clearAiKey() {
    localStorage.removeItem('stashbook_gemini_api_key');
    const input = document.getElementById('vb-gemini-key-input');
    if (input) input.value = '';
    window.stashApp?.showToast('AI Key cleared. Unlimited Free In-Browser OCR active.', 'info');
    const modal = document.getElementById('vb-ai-key-modal');
    if (modal && modal.open) modal.close();
  }

  // ─── NORMALIZATION & VALIDATION ────────────────────────────────────────────
  normalizeExtractedData(data) {
    if (!data || typeof data !== 'object') return null;

    const today = new Date().toISOString().split('T')[0];
    const dueDate = new Date(Date.now() + 30 * 86400000).toISOString().split('T')[0];

    let rawVendorName = (data.vendor?.name || data.vendor_name || data.supplier_name || '').trim();
    // Discard document headers mistakenly extracted as vendor name (e.g. "PURCHASE CHALLAN", "a' pyRCHASE CHALLAN", "TAX INVOICE")
    if (!rawVendorName ||
        /^(?:a['`’]?\s*)?(?:py?rchase\s*challan|purchase\s*challan|challan|delivery\s*challan|tax\s*invoice|cash\s*memo|estimate|bill\s*of\s*supply|retail\s*invoice|invoice|bill)$/i.test(rawVendorName) ||
        /\b(?:py?rchase\s*challan|delivery\s*challan)\b/i.test(rawVendorName)) {
      rawVendorName = '';
    }

    const vendor = {
      name: rawVendorName,
      gstin: (data.vendor?.gstin || data.gstin || null)?.trim()?.toUpperCase() || null,
      phone: (data.vendor?.phone || data.phone || null)?.trim() || null,
      address: (data.vendor?.address || data.address || null)?.trim() || null
    };

    let invNum = (data.invoice?.invoice_number || data.invoice_number || data.bill_number || '').trim();
    if (!invNum) invNum = `BILL-${Math.floor(1000 + Math.random() * 9000)}`;

    let invDate = (data.invoice?.invoice_date || data.invoice_date || data.date || today).trim();
    if (/^\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{4}$/.test(invDate)) {
      const parts = invDate.split(/[\/\-.]/);
      invDate = `${parts[2]}-${parts[1].padStart(2, '0')}-${parts[0].padStart(2, '0')}`;
    } else if (!/^\d{4}-\d{2}-\d{2}$/.test(invDate)) {
      invDate = today;
    }

    let invDueDate = (data.invoice?.due_date || data.due_date || dueDate).trim();
    if (/^\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{4}$/.test(invDueDate)) {
      const parts = invDueDate.split(/[\/\-.]/);
      invDueDate = `${parts[2]}-${parts[1].padStart(2, '0')}-${parts[0].padStart(2, '0')}`;
    } else if (!/^\d{4}-\d{2}-\d{2}$/.test(invDueDate)) {
      invDueDate = dueDate;
    }

    // Line items
    let rawItems = Array.isArray(data.items) && data.items.length > 0 ? data.items : [];
    let items = rawItems.map((it, idx) => {
      const qty = parseFloat(it.quantity || it.qty || 1) || 1;
      let rate = parseFloat(it.rate || it.price || it.unit_price || 0) || 0;
      const gst = parseFloat(it.gst_percent !== undefined ? it.gst_percent : (it.tax_percent !== undefined ? it.tax_percent : (it.gst || 0))) || 0;
      let amount = parseFloat(it.amount || it.total || (qty * rate * (1 + gst / 100))) || 0;
      if ((!rate || rate <= 0) && amount > 0) {
        rate = amount / qty;
      }
      if ((!amount || amount <= 0) && rate > 0) {
        amount = qty * rate * (1 + gst / 100);
      }

      return {
        description: (it.description || it.name || it.item_name || `Item ${idx + 1}`).trim(),
        hsn_sac: (it.hsn_sac || it.hsn || it.sac || '').trim(),
        quantity: qty,
        unit: (it.unit || 'unit').trim(),
        rate: rate,
        discount: parseFloat(it.discount || 0) || 0,
        taxable_amount: parseFloat(it.taxable_amount || (qty * rate)) || (qty * rate),
        gst_percent: gst,
        cgst: parseFloat(it.cgst || 0) || 0,
        sgst: parseFloat(it.sgst || 0) || 0,
        igst: parseFloat(it.igst || 0) || 0,
        amount: amount
      };
    });

    const summary = {
      subtotal: parseFloat(data.summary?.subtotal || data.subtotal || 0) || 0,
      discount: parseFloat(data.summary?.discount || data.discount || 0) || 0,
      cgst: parseFloat(data.summary?.cgst || data.cgst || 0) || 0,
      sgst: parseFloat(data.summary?.sgst || data.sgst || 0) || 0,
      igst: parseFloat(data.summary?.igst || data.igst || 0) || 0,
      round_off: parseFloat(data.summary?.round_off || 0) || 0,
      grand_total: parseFloat(data.summary?.grand_total || data.grand_total || data.total || 0) || 0
    };

    if (items.length === 0) {
      const rate = summary.subtotal > 0 ? summary.subtotal : (summary.grand_total > 0 ? summary.grand_total : 0);
      items = [
        {
          description: 'Supplies / Goods (As per scanned bill)',
          hsn_sac: '',
          quantity: 1,
          unit: 'unit',
          rate: rate,
          discount: 0,
          taxable_amount: rate,
          gst_percent: summary.subtotal > 0 && summary.grand_total > summary.subtotal
            ? Math.round(((summary.grand_total - summary.subtotal) / summary.subtotal) * 100)
            : 0,
          amount: summary.grand_total > 0 ? summary.grand_total : rate
        }
      ];
    }

    if (summary.grand_total === 0 && items.length > 0) {
      const sumItems = items.reduce((sum, i) => sum + (i.amount || 0), 0);
      if (sumItems > 0) summary.grand_total = sumItems;
    }
    if (summary.subtotal === 0 && items.length > 0) {
      const sumSub = items.reduce((sum, i) => sum + ((i.quantity || 1) * (i.rate || 0)), 0);
      if (sumSub > 0) summary.subtotal = sumSub;
    }

    return {
      vendor,
      invoice: {
        invoice_number: invNum,
        invoice_date: invDate,
        due_date: invDueDate
      },
      items,
      summary,
      confidence: data.confidence || 0.95
    };
  }

  // ─── GEMINI 1.5 FLASH VISION EXTRACTOR (1,500 FREE BILLS/DAY) ─────────────
  async extractWithGeminiVision(base64Content, apiKey) {
    let mimeType = 'image/jpeg';
    let cleanBase64 = base64Content || '';

    if (cleanBase64.startsWith('data:')) {
      const parts = cleanBase64.split(';base64,');
      mimeType = parts[0].replace('data:', '') || 'image/jpeg';
      cleanBase64 = parts[1] || '';
    } else if (cleanBase64.startsWith('http://') || cleanBase64.startsWith('https://') || cleanBase64.startsWith('blob:')) {
      try {
        const resp = await fetch(cleanBase64);
        const blob = await resp.blob();
        mimeType = blob.type || 'image/jpeg';
        cleanBase64 = await new Promise((resolve) => {
          const reader = new FileReader();
          reader.onloadend = () => {
            const res = reader.result || '';
            resolve((res.split(';base64,')[1] || '').trim());
          };
          reader.readAsDataURL(blob);
        });
      } catch (fetchErr) {
        console.warn('[VendorBillScanner] URL to base64 conversion note:', fetchErr);
      }
    }

    const prompt = `You are an expert accounting document, GST invoice, and purchase challan parser.
Analyze this physical vendor bill / receipt / purchase challan image carefully. It may be machine-printed or handwritten with pen.
Extract all details into strict JSON format with this exact structure:
{
  "vendor": {
    "name": "Supplier / Vendor store or person name",
    "gstin": "GSTIN or Tax ID if found, else null",
    "phone": "Phone number if found, else null",
    "address": "Vendor address if found, else null"
  },
  "invoice": {
    "invoice_number": "Challan / Bill / Invoice number (e.g. from 'No.' or 'Challan No' or 'Bill No')",
    "invoice_date": "YYYY-MM-DD",
    "due_date": "YYYY-MM-DD"
  },
  "items": [
    {
      "description": "Item or service description (e.g. Material Name)",
      "hsn_sac": "HSN or SAC code if found, else null",
      "quantity": 1,
      "unit": "unit",
      "rate": 100,
      "discount": 0,
      "taxable_amount": 100,
      "gst_percent": 0,
      "cgst": 0,
      "sgst": 0,
      "igst": 0,
      "amount": 100
    }
  ],
  "summary": {
    "subtotal": 100,
    "discount": 0,
    "cgst": 0,
    "sgst": 0,
    "igst": 0,
    "round_off": 0,
    "grand_total": 100
  },
  "confidence": 0.95
}
CRITICAL RULES:
- VENDOR NAME RULE: The vendor name is ONLY the supplier/shop/store name (e.g. from shop header, logo, or 'Supplier:' line). NEVER extract document titles like 'PURCHASE CHALLAN', 'CHALLAN', 'TAX INVOICE', 'INVOICE', 'CASH MEMO', 'ESTIMATE', 'DELIVERY CHALLAN', or 'RETAIL INVOICE' as the vendor name! If no distinct vendor/seller name is identified, set vendor.name to "".
- Can be a printed GST tax invoice or a handwritten purchase challan / cash memo.
- If date is in DD/MM/YY or DD/MM/YYYY, convert to YYYY-MM-DD.
- For challans or non-GST bills, set gst_percent, cgst, sgst, igst to 0, and subtotal equal to grand_total.
- All numbers MUST be numeric values, not strings.
- Return ONLY valid JSON, with NO surrounding explanation or markdown.`;

    const payload = {
      contents: [
        {
          parts: [
            { text: prompt },
            {
              inlineData: {
                mimeType: mimeType,
                data: cleanBase64
              }
            }
          ]
        }
      ],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: 'application/json'
      }
    };

    const models = ['gemini-flash-lite-latest', 'gemini-flash-latest', 'gemini-3.8-flash', 'gemini-3.5-flash-lite'];
    let lastErr = null;

    for (const model of models) {
      let controller = null;
      let timeoutId = null;
      try {
        controller = new AbortController();
        timeoutId = setTimeout(() => controller.abort(), 15000);

        const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          signal: controller.signal
        });
        clearTimeout(timeoutId);

        if (!res.ok) {
          const errJson = await res.json().catch(() => ({}));
          throw new Error(errJson?.error?.message || `HTTP ${res.status}`);
        }

        const data = await res.json();
        const parts = data?.candidates?.[0]?.content?.parts || [];
        let text = '';
        for (const p of parts) {
          if (p.text && !p.thought) {
            text = p.text;
            break;
          }
        }
        if (!text) {
          text = parts.map(p => p.text || '').join('\n');
        }

        let parsed = null;
        try {
          parsed = JSON.parse((text || '').trim());
        } catch (_) {
          const match = (text || '').match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
          if (match && match[1]) {
            try { parsed = JSON.parse(match[1].trim()); } catch (_) {}
          }
          if (!parsed && text) {
            const firstBrace = text.indexOf('{');
            const lastBrace = text.lastIndexOf('}');
            if (firstBrace !== -1 && lastBrace > firstBrace) {
              try { parsed = JSON.parse(text.slice(firstBrace, lastBrace + 1)); } catch (_) {}
            }
          }
        }
        if (!parsed) throw new Error('Could not parse structured JSON from Gemini AI');
        const normalized = this.normalizeExtractedData(parsed);
        if (normalized) normalized._engine = 'gemini';
        return normalized;
      } catch (err) {
        if (timeoutId) clearTimeout(timeoutId);
        lastErr = err;
        console.warn(`[VendorBillScanner] Gemini ${model} note:`, err.message);
      }
    }

    throw lastErr || new Error('Failed to extract with Gemini Vision');
  }

  // ─── IN-BROWSER TESSERACT OCR EXTRACTOR (100% FREE & UNLIMITED) ────────────
  async extractWithClientOCR(fileOrBlob, previewUrl) {
    if (typeof Tesseract === 'undefined') {
      throw new Error('Tesseract OCR engine is not loaded in browser');
    }

    let imageSource = previewUrl;
    if (!imageSource && fileOrBlob) {
      imageSource = URL.createObjectURL(fileOrBlob);
    }

    const worker = await Tesseract.createWorker('eng', 1, {
      logger: (m) => {
        if (m && m.status === 'recognizing text' && typeof m.progress === 'number') {
          const pct = Math.round(m.progress * 100);
          this.updateProcessingStep(`Reading paper bill (${pct}%)...`);
        }
      }
    });

    const ret = await worker.recognize(imageSource);
    await worker.terminate();

    const ocrText = (ret && ret.data && ret.data.text) ? ret.data.text : '';
    console.log('[VendorBillScanner] Raw OCR text recognized:\n', ocrText);

    if (!ocrText || ocrText.trim().length < 5) {
      throw new Error('No readable text detected on bill image');
    }

    return this.parseOcrTextToInvoice(ocrText);
  }

  // ─── PARSE RAW OCR TEXT TO INVOICE STRUCTURE ──────────────────────────────
  parseOcrTextToInvoice(ocrText) {
    if (!ocrText || typeof ocrText !== 'string') return null;

    const lines = ocrText.split('\n').map(l => l.trim()).filter(l => l.length > 0);
    const today = new Date().toISOString().split('T')[0];
    const dueDate = new Date(Date.now() + 30 * 86400000).toISOString().split('T')[0];

    // 1. Vendor Name detection
    const ignoredPatterns = [
      /INVOICE/i,
      /CASH\s*MEMO/i,
      /RETAIL/i,
      /BILL\s*OF\s*SUPPLY/i,
      /ORIGINAL/i,
      /DUPLICATE/i,
      /TRIPLICATE/i,
      /ESTIMATE/i,
      /DELIVERY\s*CHALLAN/i,
      /PURCHASE/i,
      /PYRCHASE/i,
      /CHALLAN/i,
      /ORDER/i,
      /QUOTATION/i,
      /CUSTOMER\s*COPY/i,
      /CONSIGNEE/i,
      /BUYER/i,
      /SHIP\s*TO/i,
      /BILL\s*TO/i,
      /GSTIN/i,
      /GST\s*NO/i,
      /PHONE/i,
      /TEL/i,
      /MOB/i,
      /DATE/i,
      /BILL\s*NO/i,
      /CIN/i,
      /PAN/i,
      /WELCOME/i,
      /THANK\s*YOU/i,
      /SR\.?\s*NO/i,
      /MATERIAL\s*NAME/i,
      /UNIT\s*RATE/i,
      /QTY\.?/i,
      /AMOUNT/i
    ];

    // 1. Explicit Supplier / Vendor detection (e.g., "Supplier : Risee one")
    let vendorName = '';
    const supplierMatch = ocrText.match(/(?:Supplier|Vendor|Seller|From|M\/s\.?)[\s:.-]+([^\n\r,]+)/i);
    if (supplierMatch) {
      const candidate = supplierMatch[1].replace(/^[#:\s.-]+/, '').trim();
      if (candidate.length >= 3 && !ignoredPatterns.some(p => p.test(candidate))) {
        vendorName = candidate;
      }
    }

    if (!vendorName) {
      for (let i = 0; i < Math.min(lines.length, 8); i++) {
        const line = lines[i];
        if (line.length < 3) continue;
        const isIgnored = ignoredPatterns.some(p => p.test(line));
        if (!isIgnored && /[a-zA-Z]/.test(line)) {
          const candidate = line.replace(/^[#:\s.-]+/, '').trim();
          // Filter out short 1-2 character OCR noise like "fT", "a.", "==", etc.
          if (candidate.length >= 3 && /[a-zA-Z]{2,}/.test(candidate)) {
            vendorName = candidate;
            break;
          }
        }
      }
    }

    // 2. GSTIN detection (Indian GSTIN format: 15 chars)
    const gstMatch = ocrText.match(/\b([0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1})\b/i);
    const gstin = gstMatch ? gstMatch[1].toUpperCase() : null;

    // 3. Phone Number detection
    const phoneMatch = ocrText.match(/(?:(?:Tel|Mob|Phone|Contact|Cell)[\s.:-]*)?(?:\+91[\s-]?)?([6-9]\d{9})\b/i);
    const phone = phoneMatch ? phoneMatch[1] : null;

    // 4. Address detection
    const addrKeywords = ['road', 'street', 'nagar', 'bazaar', 'opp', 'near', 'market', 'floor', 'lane', 'main', 'complex', 'dist', 'city', 'pin'];
    let address = null;
    for (let i = 1; i < Math.min(lines.length, 8); i++) {
      const lower = lines[i].toLowerCase();
      if (addrKeywords.some(k => lower.includes(k)) || /\b[1-9][0-9]{5}\b/.test(lower)) {
        address = lines[i];
        break;
      }
    }

    // 5. Invoice / Challan / Bill Number (e.g. "No. 1765" or "Challan No: 1765" or "Inv: 123")
    let invoiceNumber = '';
    const invExplicitMatch = ocrText.match(/(?:(?:Invoice|Bill|Inv|Challan|Cash\s*Memo|Ref)\s*(?:No|Num|Number|#)?|(?:^|\n)\s*(?:No|Challan)[\s.:#-]*)[\s:.-]*([A-Za-z0-9\/-]{2,30})/i);
    if (invExplicitMatch) {
      invoiceNumber = invExplicitMatch[1].replace(/^[#:\s.-]+/, '').trim();
    } else {
      const invColonMatch = ocrText.match(/(?:Invoice|Bill|Inv|Challan|Ref)[\s]*:[\s]*([A-Za-z0-9\/-]{2,30})/i);
      if (invColonMatch) {
        invoiceNumber = invColonMatch[1].replace(/^[#:\s.-]+/, '').trim();
      }
    }
    const invalidWords = ['date', 'dt', 'tax', 'invoice', 'memo', 'bill', 'cash', 'original', 'for', 'copy', 'retail', 'challan'];
    if (!invoiceNumber || invalidWords.includes(invoiceNumber.toLowerCase()) || invoiceNumber.length < 2) {
      invoiceNumber = '';
    }

    // 6. Dates (e.g. "Date: 10/02/26")
    let invoiceDate = today;
    const dtMatch = ocrText.match(/(?:Invoice\s*Date|Bill\s*Date|Date|Dt)[\s:.-]*(\d{1,2}[\/\-.](?:[01]?\d|[A-Za-z]{3})[\/\-.]\d{2,4})/i) ||
                    ocrText.match(/\b(\d{1,2}[\/\-.](?:[01]?\d|[A-Za-z]{3})[\/\-.]\d{2,4})\b/);
    if (dtMatch) {
      const rawDt = dtMatch[1];
      const parts = rawDt.split(/[\/\-.]/);
      if (parts.length === 3) {
        let day = parts[0];
        let month = parts[1];
        let year = parts[2];

        const monthNames = { jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06', jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12' };
        if (monthNames[month.toLowerCase()]) {
          month = monthNames[month.toLowerCase()];
        }

        if (year.length === 2) year = '20' + year;
        if (day.length === 1) day = '0' + day;
        if (month.length === 1) month = '0' + month;

        if (parseInt(year) >= 2000 && parseInt(year) <= 2035) {
          invoiceDate = `${year}-${month}-${day}`;
        }
      }
    }

    // 7. Amounts
    let grandTotal = 0;
    const gtMatch = ocrText.match(/(?:Grand\s*Total|Total\s*Amount|Net\s*Amount|Invoice\s*Total|Total\s*Payable|Amount\s*Payable|Total\s*Value|Total\s*Due|Balance\s*Due|Net\s*Payable|Final\s*Total)[\s:₹Rs.]*([0-9,]+(?:\.[0-9]{1,2})?)/i);
    if (gtMatch) {
      grandTotal = parseFloat(gtMatch[1].replace(/,/g, '')) || 0;
    } else {
      const standaloneTotal = ocrText.match(/(?:^|\n)[ \t]*(?:Total|Net)[\s:₹Rs.]*([0-9,]+(?:\.[0-9]{1,2})?)/i);
      if (standaloneTotal) {
        grandTotal = parseFloat(standaloneTotal[1].replace(/,/g, '')) || 0;
      }
    }

    const subMatch = ocrText.match(/(?:Sub\s*Total|Taxable\s*(?:Amount|Value)?|Total\s*Taxable|Net\s*Value)[\s:₹Rs.]*([0-9,]+(?:\.[0-9]{1,2})?)/i);
    let subtotal = subMatch ? parseFloat(subMatch[1].replace(/,/g, '')) || 0 : 0;

    const cgstMatch = ocrText.match(/(?:CGST)[\s:₹Rs.]*([0-9,]+(?:\.[0-9]{1,2})?)/i);
    const sgstMatch = ocrText.match(/(?:SGST)[\s:₹Rs.]*([0-9,]+(?:\.[0-9]{1,2})?)/i);
    const igstMatch = ocrText.match(/(?:IGST)[\s:₹Rs.]*([0-9,]+(?:\.[0-9]{1,2})?)/i);

    const cgst = cgstMatch ? parseFloat(cgstMatch[1].replace(/,/g, '')) || 0 : 0;
    const sgst = sgstMatch ? parseFloat(sgstMatch[1].replace(/,/g, '')) || 0 : 0;
    const igst = igstMatch ? parseFloat(igstMatch[1].replace(/,/g, '')) || 0 : 0;
    const totalTax = cgst + sgst + igst;

    if (grandTotal === 0) {
      const allNumbers = (ocrText.match(/\b\d{1,6}\.\d{2}\b/g) || []).map(n => parseFloat(n));
      if (allNumbers.length > 0) {
        grandTotal = Math.max(...allNumbers);
      }
    }

    if (subtotal === 0 && grandTotal > 0) {
      subtotal = totalTax > 0 ? Math.max(0, grandTotal - totalTax) : grandTotal;
    }

    // 8. Line items parsing (handles both typed tabular rows and simple paper challans)
    const items = [];
    for (const line of lines) {
      // Format 1: desc qty rate amt
      let itemRow = line.match(/^([A-Za-z0-9\s&()/-]{3,35})\s+(\d+(?:\.\d+)?)\s*(?:pcs|box|kg|pk|nos|mtr|set|units?)?\s+([0-9,]+(?:\.\d+)?)\s+([0-9,]+(?:\.\d+)?)$/i);
      if (itemRow) {
        const desc = itemRow[1].trim();
        const qty = parseFloat(itemRow[2]) || 1;
        const rate = parseFloat(itemRow[3].replace(/,/g, '')) || 0;
        const amt = parseFloat(itemRow[4].replace(/,/g, '')) || (qty * rate);

        if (!ignoredPatterns.some(p => p.test(desc)) && rate > 0) {
          items.push({
            description: desc,
            hsn_sac: '',
            quantity: qty,
            unit: 'unit',
            rate: rate,
            discount: 0,
            taxable_amount: qty * rate,
            gst_percent: totalTax > 0 ? 18 : 0,
            amount: amt
          });
          continue;
        }
      }

      // Format 2: sr_no? desc qty? amt (common in handwritten challans: "1 Biometric Installation charge 1500" or "cat-6 cable 250")
      itemRow = line.match(/^(?:[0-9]{1,2}[\s.)-]*)?([A-Za-z][A-Za-z0-9\s&()/-]{2,35}?)\s+(?:(\d+(?:\.\d+)?)\s+)?([0-9,]+(?:\.\d{2})?)$/i);
      if (itemRow) {
        const desc = itemRow[1].trim();
        const qty = parseFloat(itemRow[2]) || 1;
        const amt = parseFloat(itemRow[3].replace(/,/g, '')) || 0;
        if (!ignoredPatterns.some(p => p.test(desc)) && amt > 0 && !/(?:total|subtotal|tax|cgst|sgst|round)/i.test(desc)) {
          items.push({
            description: desc,
            hsn_sac: '',
            quantity: qty,
            unit: 'unit',
            rate: amt / qty,
            discount: 0,
            taxable_amount: amt,
            gst_percent: 0,
            amount: amt
          });
        }
      }
    }

    if (items.length === 0 && grandTotal > 0) {
      items.push({
        description: 'Items as per scanned bill',
        hsn_sac: '',
        quantity: 1,
        unit: 'unit',
        rate: grandTotal,
        discount: 0,
        taxable_amount: grandTotal,
        gst_percent: 0,
        amount: grandTotal
      });
    }

    const normalized = this.normalizeExtractedData({
      vendor: {
        name: vendorName,
        gstin: gstin,
        phone: phone,
        address: address
      },
      invoice: {
        invoice_number: invoiceNumber,
        invoice_date: invoiceDate,
        due_date: dueDate
      },
      items: items,
      summary: {
        subtotal: subtotal || grandTotal || 0,
        discount: 0,
        cgst: cgst,
        sgst: sgst,
        igst: igst,
        round_off: 0,
        grand_total: grandTotal || 0
      },
      confidence: 0.85
    });
    if (normalized) normalized._engine = 'ocr';
    return normalized;
  }

  // ─── 4. SECURE MULTI-TIER AI EXTRACTION PIPELINE ───────────────────────────
  async extractWithAI(blob, previewUrl, storageUrl, isPdf) {
    const bizId = (window.apiClient && window.apiClient.getUserBusinessId()) || 'default-biz';

    // Prepare base64 payload
    let base64Content = previewUrl;
    if (isPdf || !base64Content || !base64Content.startsWith('data:')) {
      base64Content = await new Promise((res) => {
        const r = new FileReader();
        r.onloadend = () => res(r.result);
        r.readAsDataURL(blob);
      });
    }

    // 1. TIER 1: Google Gemini Flash Vision AI (High Precision, Multi-layout, 1,500 free bills/day)
    const geminiKey = this.getGeminiApiKey();
    if (geminiKey) {
      try {
        this.updateProcessingStep('Analyzing bill with Google Gemini AI Vision...');
        const geminiResult = await this.extractWithGeminiVision(base64Content, geminiKey);
        if (geminiResult && (
          geminiResult.vendor?.name ||
          geminiResult.invoice?.invoice_number ||
          geminiResult.summary?.grand_total > 0 ||
          (geminiResult.items && geminiResult.items.length > 0)
        )) {
          window.stashApp?.showToast('⚡ Extracted with Google Gemini AI Vision!', 'success');
          return geminiResult;
        }
      } catch (geminiErr) {
        console.warn('[VendorBillScanner] Gemini Vision direct note:', geminiErr.message);
        this.updateProcessingStep('Switching to Cloud AI Scan Service...');
      }
    }

    // 2. TIER 2: Vercel Serverless Function & Backend AI endpoint
    let apiBase = (window.apiClient && window.apiClient.baseUrl) || '';
    const endpoint = apiBase ? `${apiBase.replace(/\/+$/, '')}/api/vendor-bills/ai-scan` : '/api/vendor-bills/ai-scan';
    let t2Controller = null;
    let t2Timeout = null;
    try {
      this.updateProcessingStep('Analyzing bill via Cloud AI Scan Service...');
      t2Controller = new AbortController();
      t2Timeout = setTimeout(() => t2Controller.abort(), 15000);
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-business-id': bizId
        },
        body: JSON.stringify({
          image: base64Content,
          isPdf: isPdf,
          fileName: isPdf ? 'invoice.pdf' : 'bill.jpg',
          storageUrl: storageUrl,
          apiKey: geminiKey || undefined
        }),
        signal: t2Controller.signal
      });
      clearTimeout(t2Timeout);

      if (res.ok) {
        const data = await res.json();
        // Never accept fake mock vendors!
        const fakeNames = ["National Wholesale Supplies Ltd.", "Test Wholesale Supplies Ltd."];
        if (data && data.success && data.extractedData && !fakeNames.includes(data.extractedData.vendor?.name)) {
          const normalized = this.normalizeExtractedData(data.extractedData);
          if (normalized && (
            normalized.vendor?.name ||
            normalized.invoice?.invoice_number ||
            normalized.summary?.grand_total > 0 ||
            (normalized.items && normalized.items.length > 0)
          )) {
            window.stashApp?.showToast('⚡ Extracted with AI Scan Service!', 'success');
            normalized._engine = 'gemini';
            return normalized;
          }
        }
      }
    } catch (tier2Err) {
      if (t2Timeout) clearTimeout(t2Timeout);
      console.warn('[VendorBillScanner] Cloud AI endpoint note:', tier2Err.message);
    }

    // 3. TIER 3: Client-side In-Browser OCR (Tesseract.js - 100% Free & Unlimited)
    if (typeof Tesseract !== 'undefined' && !isPdf) {
      try {
        this.updateProcessingStep('Reading paper bill text with In-Browser OCR...');
        const ocrResult = await this.extractWithClientOCR(blob, previewUrl || base64Content);
        if (ocrResult && (ocrResult.vendor?.name || ocrResult.invoice?.invoice_number || ocrResult.summary?.grand_total > 0)) {
          window.stashApp?.showToast('📄 Extracted with In-Browser OCR (100% Free & Unlimited)!', 'success');
          return ocrResult;
        }
      } catch (ocrErr) {
        console.warn('[VendorBillScanner] Client OCR note:', ocrErr.message);
      }
    }

    // 4. Fallback parser (ensures zero user blocking, leaves fields clean for manual check)
    return this.fallbackInvoiceParser(base64Content);
  }

  fallbackInvoiceParser(base64Data) {
    const today = new Date().toISOString().split('T')[0];
    const dueDate = new Date(Date.now() + 30 * 86400000).toISOString().split('T')[0];
    const defaultBillNum = `BILL-${Math.floor(1000 + Math.random() * 9000)}`;

    return {
      vendor: {
        name: "General Supplier",
        gstin: null,
        phone: null,
        address: null
      },
      invoice: {
        invoice_number: defaultBillNum,
        invoice_date: today,
        due_date: dueDate
      },
      items: [
        {
          description: "Items as per scanned bill",
          hsn_sac: "",
          quantity: 1,
          unit: "unit",
          rate: 0,
          discount: 0,
          taxable_amount: 0,
          gst_percent: 0,
          cgst: 0,
          sgst: 0,
          igst: 0,
          amount: 0
        }
      ],
      summary: {
        subtotal: 0,
        discount: 0,
        cgst: 0,
        sgst: 0,
        igst: 0,
        round_off: 0,
        grand_total: 0
      },
      payment: {
        payment_status: "unpaid",
        payment_method: null
      },
      confidence: 0.0
    };
  }

  // Quick re-scan from review modal using Gemini Vision AI
  async reanalyzeCurrentBillWithAI() {
    let key = this.getGeminiApiKey();
    if (!key) {
      this.openAiKeyPrompt();
      return;
    }
    const imgEl = document.getElementById('vbr-bill-image');
    const base64 = (imgEl && imgEl.src) || this.currentAttachmentUrl;
    if (!base64) {
      window.stashApp?.showToast('No bill image available to re-analyze', 'warning');
      return;
    }

    try {
      this.showProcessingModal();
      this.updateProcessingStep('Re-analyzing with Google Gemini AI Vision...');
      const geminiResult = await this.extractWithGeminiVision(base64, key);
      this.hideProcessingModal();
      if (geminiResult) {
        this.openReviewModal(geminiResult, base64);
        window.stashApp?.showToast('⚡ Extracted with Google Gemini AI Vision!', 'success');
      }
    } catch (err) {
      this.hideProcessingModal();
      window.stashApp?.showToast('AI Vision note: ' + err.message, 'danger');
    }
  }

  // ─── 5. VENDOR & PRODUCT MATCHING ──────────────────────────────────────────
  matchVendor(extractedVendor) {
    if (!extractedVendor) return { matched: null, isNew: true };
    const vendors = (window.stashState?.state?.vendors) || [];
    
    // 1. Match by GSTIN
    if (extractedVendor.gstin) {
      const cleanGstin = extractedVendor.gstin.trim().toUpperCase();
      const byGst = vendors.find(v => v.taxId && v.taxId.trim().toUpperCase() === cleanGstin);
      if (byGst) return { matched: byGst, isNew: false, matchReason: 'GSTIN' };
    }

    // 2. Match by Phone
    if (extractedVendor.phone) {
      const cleanPhone = extractedVendor.phone.replace(/\D/g, '');
      if (cleanPhone.length >= 7) {
        const byPhone = vendors.find(v => v.phone && v.phone.replace(/\D/g, '').includes(cleanPhone));
        if (byPhone) return { matched: byPhone, isNew: false, matchReason: 'Phone' };
      }
    }

    // 3. Match by Name (exact or normalized)
    if (extractedVendor.name) {
      const cleanName = extractedVendor.name.trim().toLowerCase();
      const byName = vendors.find(v => v.name && v.name.trim().toLowerCase() === cleanName);
      if (byName) return { matched: byName, isNew: false, matchReason: 'Name' };
    }

    return { matched: null, isNew: true };
  }

  // ─── 6. REVIEW MODAL & VALIDATION ──────────────────────────────────────────
  openReviewModal(extracted, previewUrl) {
    this.currentExtracted = extracted;
    this.currentAttachmentUrl = previewUrl;

    const modal = document.getElementById('vb-review-modal');
    if (!modal) return;

    // Guidance Banner (shows if basic OCR was used or no AI key set)
    const ocrTipAlert = document.getElementById('vbr-ocr-tip-alert');
    if (ocrTipAlert) {
      if (extracted._engine === 'ocr' || !this.getGeminiApiKey()) {
        ocrTipAlert.style.display = 'flex';
      } else {
        ocrTipAlert.style.display = 'none';
      }
    }

    // 1. Match vendor
    const { matched, isNew, matchReason } = this.matchVendor(extracted.vendor);
    this.matchedVendorId = matched ? matched.id : null;
    this.isNewVendor = isNew;

    // Render vendor matching alert
    const matchAlert = document.getElementById('vbr-vendor-match-alert');
    if (matchAlert) {
      if (matched) {
        matchAlert.className = 'vbr-alert vbr-alert-success';
        matchAlert.innerHTML = `
          <span>✓ <strong>Vendor Found (${matchReason} match):</strong> ${matched.name}</span>
          <button type="button" class="btn btn-xs btn-glass" onclick="window.vendorBillScanner.toggleNewVendorMode(false)">[Use Existing Vendor]</button>
        `;
      } else {
        matchAlert.className = 'vbr-alert vbr-alert-info';
        matchAlert.innerHTML = `
          <span>⚡ <strong>New Vendor Detected:</strong> "${extracted.vendor?.name || 'Unknown'}"</span>
          <button type="button" class="btn btn-xs btn-primary-green" onclick="window.vendorBillScanner.toggleNewVendorMode(true)">[Create New Vendor]</button>
        `;
      }
    }

    // Duplicate check
    const bills = window.stashState?.state?.vendorBills || [];
    const invNum = extracted.invoice?.invoice_number || '';
    const isDuplicate = bills.some(b => b.billNumber && b.billNumber.trim().toLowerCase() === invNum.trim().toLowerCase());
    const dupAlert = document.getElementById('vbr-duplicate-alert');
    if (dupAlert) {
      if (isDuplicate) {
        dupAlert.style.display = 'block';
        dupAlert.innerHTML = `⚠️ <strong>Possible duplicate vendor bill detected:</strong> Bill #${invNum} already exists in StashBook. Please verify.`;
      } else {
        dupAlert.style.display = 'none';
      }
    }

    // Image preview
    const imgEl = document.getElementById('vbr-bill-image');
    if (imgEl) imgEl.src = previewUrl;

    // Populate form fields
    const set = (id, val) => { const el = document.getElementById(id); if (el) el.value = val !== null && val !== undefined ? val : ''; };
    set('vbr-vendor-name', (matched ? matched.name : extracted.vendor?.name) || '');
    set('vbr-vendor-gstin', (matched ? matched.taxId : extracted.vendor?.gstin) || '');
    set('vbr-vendor-phone', (matched ? matched.phone : extracted.vendor?.phone) || '');
    set('vbr-vendor-address', (matched ? matched.address : extracted.vendor?.address) || '');

    set('vbr-invoice-number', extracted.invoice?.invoice_number || '');
    set('vbr-invoice-date', extracted.invoice?.invoice_date || new Date().toISOString().split('T')[0]);
    set('vbr-due-date', extracted.invoice?.due_date || new Date(Date.now() + 30*86400000).toISOString().split('T')[0]);

    // Populate line items
    this.renderReviewItems(extracted.items || []);

    // Summary totals
    set('vbr-subtotal', extracted.summary?.subtotal || 0);
    set('vbr-discount', extracted.summary?.discount || 0);
    const defaultTaxRate = (extracted.items && extracted.items[0] && extracted.items[0].gst_percent !== undefined && extracted.items[0].gst_percent !== null)
      ? extracted.items[0].gst_percent
      : (Number(extracted.summary?.cgst || 0) + Number(extracted.summary?.sgst || 0) + Number(extracted.summary?.igst || 0) > 0 ? 18 : 0);
    set('vbr-tax-rate', defaultTaxRate);
    set('vbr-tax-amount', (Number(extracted.summary?.cgst || 0) + Number(extracted.summary?.sgst || 0) + Number(extracted.summary?.igst || 0)) || 0);
    set('vbr-grand-total', extracted.summary?.grand_total || 0);

    // Math validation
    this.recalculateReviewTotals();

    modal.showModal();
  }

  renderReviewItems(items) {
    const tbody = document.getElementById('vbr-items-tbody');
    if (!tbody) return;
    tbody.innerHTML = '';

    items.forEach((it, idx) => {
      const rowId = `vbr-item-row-${idx}`;
      const tr = document.createElement('tr');
      tr.id = rowId;
      tr.className = 'vbr-line-item-row';
      tr.dataset.unit = (it.unit && it.unit !== 'unit') ? it.unit : 'pcs';
      const effectiveRate = it.rate || it.price || (it.amount && it.quantity ? (it.amount / it.quantity) : (it.amount || 0));
      const effectiveGst = it.gst_percent !== undefined && it.gst_percent !== null ? it.gst_percent : 0;
      tr.innerHTML = `
        <td class="table-cell">
          <input type="text" class="glass-input vbr-item-desc" style="width:100%;font-weight:600;" value="${it.description || ''}" oninput="window.vendorBillScanner.recalculateReviewTotals()">
          <input type="text" class="glass-input vbr-item-hsn" style="width:100%;font-size:11px;color:#94A3B8;margin-top:2px;" placeholder="HSN/SAC" value="${it.hsn_sac || ''}">
        </td>
        <td class="table-cell" style="width:12%;">
          <input type="number" class="glass-input vbr-item-qty" style="width:100%;" value="${it.quantity || 1}" min="1" step="any" oninput="window.vendorBillScanner.recalculateReviewTotals()">
        </td>
        <td class="table-cell" style="width:18%;">
          <input type="number" class="glass-input vbr-item-rate" style="width:100%;" value="${effectiveRate}" step="any" min="0" oninput="window.vendorBillScanner.recalculateReviewTotals()">
        </td>
        <td class="table-cell" style="width:15%;">
          <input type="number" class="glass-input vbr-item-gst" style="width:100%;" value="${effectiveGst}" min="0" max="100" oninput="window.vendorBillScanner.recalculateReviewTotals()">
        </td>
        <td class="table-cell" style="width:18%;text-align:right;">
          <span class="vbr-item-total" style="font-weight:700;color:var(--sb-navy-text);">${window.stashState ? window.stashState.formatCurrency(it.amount || 0) : '$' + (it.amount || 0)}</span>
        </td>
        <td class="table-cell" style="width:5%;text-align:center;">
          <button type="button" class="btn btn-outline-danger btn-xs btn-icon-only" onclick="document.getElementById('${rowId}').remove();window.vendorBillScanner.recalculateReviewTotals()">✕</button>
        </td>
      `;
      tbody.appendChild(tr);
    });
  }

  addReviewLineItem() {
    const tbody = document.getElementById('vbr-items-tbody');
    if (!tbody) return;
    const idx = Date.now();
    const rowId = `vbr-item-row-${idx}`;
    const tr = document.createElement('tr');
    tr.id = rowId;
    tr.className = 'vbr-line-item-row';
    tr.innerHTML = `
      <td class="table-cell">
        <input type="text" class="glass-input vbr-item-desc" style="width:100%;font-weight:600;" placeholder="Item description" oninput="window.vendorBillScanner.recalculateReviewTotals()">
        <input type="text" class="glass-input vbr-item-hsn" style="width:100%;font-size:11px;color:#94A3B8;margin-top:2px;" placeholder="HSN/SAC">
      </td>
      <td class="table-cell" style="width:12%;">
        <input type="number" class="glass-input vbr-item-qty" style="width:100%;" value="1" min="1" step="any" oninput="window.vendorBillScanner.recalculateReviewTotals()">
      </td>
      <td class="table-cell" style="width:18%;">
        <input type="number" class="glass-input vbr-item-rate" style="width:100%;" value="0" step="any" min="0" oninput="window.vendorBillScanner.recalculateReviewTotals()">
      </td>
      <td class="table-cell" style="width:15%;">
        <input type="number" class="glass-input vbr-item-gst" style="width:100%;" value="18" min="0" max="100" oninput="window.vendorBillScanner.recalculateReviewTotals()">
      </td>
      <td class="table-cell" style="width:18%;text-align:right;">
        <span class="vbr-item-total" style="font-weight:700;color:var(--sb-navy-text);">$0.00</span>
      </td>
      <td class="table-cell" style="width:5%;text-align:center;">
        <button type="button" class="btn btn-outline-danger btn-xs btn-icon-only" onclick="document.getElementById('${rowId}').remove();window.vendorBillScanner.recalculateReviewTotals()">✕</button>
      </td>
    `;
    tbody.appendChild(tr);
  }

  recalculateReviewTotals() {
    const tbody = document.getElementById('vbr-items-tbody');
    let subtotal = 0;
    let totalTax = 0;
    let hasMismatch = false;

    tbody?.querySelectorAll('tr').forEach(row => {
      const qty = parseFloat(row.querySelector('.vbr-item-qty')?.value) || 0;
      const rate = parseFloat(row.querySelector('.vbr-item-rate')?.value) || 0;
      const gstPct = parseFloat(row.querySelector('.vbr-item-gst')?.value) || 0;

      const itemSub = qty * rate;
      const itemTax = itemSub * (gstPct / 100);
      const itemTot = itemSub + itemTax;

      const totEl = row.querySelector('.vbr-item-total');
      if (totEl) {
        totEl.textContent = window.stashState ? window.stashState.formatCurrency(itemTot) : '$' + itemTot.toFixed(2);
      }

      subtotal += itemSub;
      totalTax += itemTax;
    });

    const discount = parseFloat(document.getElementById('vbr-discount')?.value) || 0;
    const grandTotal = Math.max(0, subtotal - discount + totalTax);

    const setVal = (id, val) => { const el = document.getElementById(id); if (el) el.value = val.toFixed(2); };
    setVal('vbr-subtotal', subtotal);
    setVal('vbr-tax-amount', totalTax);
    setVal('vbr-grand-total', grandTotal);

    // Quantity * Rate mismatch validation alert
    const mathAlert = document.getElementById('vbr-math-alert');
    if (mathAlert) {
      if (this.currentExtracted && this.currentExtracted.summary && this.currentExtracted.summary.grand_total) {
        const diff = Math.abs(this.currentExtracted.summary.grand_total - grandTotal);
        if (diff > 1.0) {
          mathAlert.style.display = 'block';
          mathAlert.innerHTML = `⚠️ <strong>Amount mismatch detected:</strong> Scanned total is ${window.stashState?.formatCurrency(this.currentExtracted.summary.grand_total) || this.currentExtracted.summary.grand_total}, calculated total is ${window.stashState?.formatCurrency(grandTotal) || grandTotal}. Please verify item rates.`;
        } else {
          mathAlert.style.display = 'none';
        }
      }
    }
  }

  toggleNewVendorMode(forceNew) {
    this.isNewVendor = forceNew;
    if (forceNew) {
      this.matchedVendorId = null;
      window.stashApp?.showToast('A new vendor record will be created on save.', 'info');
    }
  }

  // ─── 7. FINAL SAVE TO STASHBOOK VENDOR BILL WORKFLOW ────────────────────────
  async confirmAndSave() {
    const vendorName = document.getElementById('vbr-vendor-name')?.value.trim();
    const vendorGstin = document.getElementById('vbr-vendor-gstin')?.value.trim();
    const vendorPhone = document.getElementById('vbr-vendor-phone')?.value.trim();
    const vendorAddress = document.getElementById('vbr-vendor-address')?.value.trim();

    const billNumber = document.getElementById('vbr-invoice-number')?.value.trim();
    const billDate = document.getElementById('vbr-invoice-date')?.value;
    const dueDate = document.getElementById('vbr-due-date')?.value;
    const grandTotal = parseFloat(document.getElementById('vbr-grand-total')?.value) || 0;
    const subtotal = parseFloat(document.getElementById('vbr-subtotal')?.value) || 0;
    const taxAmount = parseFloat(document.getElementById('vbr-tax-amount')?.value) || 0;
    const discount = parseFloat(document.getElementById('vbr-discount')?.value) || 0;
    const paymentStatus = document.getElementById('vbr-payment-status')?.value || 'unpaid';

    if (!vendorName) { window.stashApp?.showToast('Vendor name is required.', 'error'); return; }
    if (!billNumber) { window.stashApp?.showToast('Invoice number is required.', 'error'); return; }
    if (!billDate) { window.stashApp?.showToast('Invoice date is required.', 'error'); return; }

    const saveBtn = document.getElementById('vbr-save-btn');
    if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = 'Saving Bill...'; }

    try {
      let finalVendorId = this.matchedVendorId;

      // 1. Create new Vendor record if vendor was not already in database
      if (!finalVendorId) {
        const newVendorPayload = {
          name: vendorName,
          companyName: vendorName,
          taxId: vendorGstin,
          phone: vendorPhone,
          address: vendorAddress,
          type: 'vendor',
          status: 'active'
        };
        const vRes = await window.apiClient.createVendor(newVendorPayload);
        if (vRes && vRes.vendor && vRes.vendor.id) {
          finalVendorId = vRes.vendor.id;
        } else {
          finalVendorId = 'v_' + Math.random().toString(36).substring(2, 9);
        }
      }

      // 2. Gather line items
      const items = [];
      document.querySelectorAll('.vbr-line-item-row').forEach((row, idx) => {
        const desc = row.querySelector('.vbr-item-desc')?.value.trim() || 'Item';
        const hsn = row.querySelector('.vbr-item-hsn')?.value.trim() || '';
        const qty = parseFloat(row.querySelector('.vbr-item-qty')?.value) || 1;
        const rate = parseFloat(row.querySelector('.vbr-item-rate')?.value) || 0;
        const gst = parseFloat(row.querySelector('.vbr-item-gst')?.value) || 0;
        const total = qty * rate * (1 + gst / 100);

        items.push({
          id: 'vbi_' + Math.random().toString(36).substring(2, 9),
          name: desc,
          description: desc,
          hsnSac: hsn,
          quantity: qty,
          unit: (row.dataset?.unit && row.dataset.unit !== 'unit') ? row.dataset.unit : 'pcs',
          price: rate,
          unitPrice: rate,
          rate: rate,
          taxRate: gst,
          total: Number(total.toFixed(2)),
          sortOrder: idx
        });
      });

      if (items.length === 0) {
        window.stashApp?.showToast('Please include at least one bill item.', 'error');
        if (saveBtn) { saveBtn.disabled = false; saveBtn.textContent = 'Confirm & Save Vendor Bill'; }
        return;
      }

      const isPaid = paymentStatus === 'paid';
      const billPayload = {
        billNumber: billNumber,
        vendorId: finalVendorId,
        vendorName: vendorName,
        billDate: billDate,
        dueDate: dueDate || billDate,
        items: items,
        subtotal: subtotal,
        discountAmount: discount,
        taxAmount: taxAmount,
        totalAmount: grandTotal,
        amountPaid: isPaid ? grandTotal : 0,
        paidAmount: isPaid ? grandTotal : 0,
        balanceDue: isPaid ? 0 : grandTotal,
        status: isPaid ? 'paid' : 'pending',
        paymentTerms: 'Net 30',
        notes: `Scanned bill attached. GSTIN: ${vendorGstin || 'N/A'}`,
        attachmentUrl: this.currentAttachmentUrl || null
      };

      // 3. Save Vendor Bill into existing StashBook workflow
      const createRes = await window.apiClient.createVendorBill(billPayload);
      const savedBill = (createRes && createRes.vendorBill) || billPayload;

      // Ensure bill is immediately added to window.stashState.state.vendorBills
      if (window.stashState && window.stashState.state) {
        if (!Array.isArray(window.stashState.state.vendorBills)) {
          window.stashState.state.vendorBills = [];
        }
        const bIdx = window.stashState.state.vendorBills.findIndex(b => b.id === savedBill.id || b.billNumber === savedBill.billNumber);
        if (bIdx >= 0) {
          window.stashState.state.vendorBills[bIdx] = savedBill;
        } else {
          window.stashState.state.vendorBills.unshift(savedBill);
        }
        try {
          localStorage.setItem('stashbook_vendor_bills_local', JSON.stringify(window.stashState.state.vendorBills));
        } catch (_) {}
      }

      // 4. Auto-sync scanned products into Stock Management
      if (window.vendorBillsStudio && typeof window.vendorBillsStudio.syncBillItemsToStock === 'function') {
        await window.vendorBillsStudio.syncBillItemsToStock(items, {
          serverAlreadySynced: Boolean(createRes && createRes.syncedStockOnServer)
        });
      }

      if (window.stashState && typeof window.stashState.saveState === 'function') {
        window.stashState.saveState();
      }

      // 5. Refresh global state (updates Vendor Ledger, Purchases, Expenses, Dashboard)
      try {
        await window.stashState?.initFromBackend();
      } catch (_) {}

      // Re-render vendor bills view, KPIs, and sidebar counter
      if (window.vendorBillsStudio && typeof window.vendorBillsStudio.render === 'function') {
        window.vendorBillsStudio.render();
      }
      const countBadge = document.getElementById("nav-purchases-count") || document.getElementById("nav-vendor-bills-count");
      if (countBadge && window.stashState?.state?.vendorBills) {
        countBadge.textContent = window.stashState.state.vendorBills.length;
      }

      if (window.inventoryStudio && typeof window.inventoryStudio.renderInventoryList === 'function') {
        window.inventoryStudio.renderInventoryList();
      }

      window.stashApp?.showToast(`Vendor Bill ${billNumber} created successfully! Product catalog & stock updated.`, 'success');
      document.getElementById('vb-review-modal')?.close();
    } catch (err) {
      console.error('[VendorBillScanner] Save bill error:', err);
      window.stashApp?.showToast('Failed to save vendor bill: ' + err.message, 'error');
    } finally {
      if (saveBtn) { saveBtn.disabled = false; saveBtn.textContent = 'Confirm & Save Vendor Bill'; }
    }
  }

  // ─── 8. DESKTOP-TO-MOBILE QR PAIRING ────────────────────────────────────────
  async openDesktopQRPairing() {
    const modal = document.getElementById('vb-qr-modal');
    if (!modal) return;

    modal.showModal();
    const qrContainer = document.getElementById('vb-qr-code-container');
    const statusText = document.getElementById('vb-qr-status-text');

    if (qrContainer) qrContainer.innerHTML = '<div class="spinner"></div><p>Generating secure scan link...</p>';
    if (statusText) statusText.textContent = 'Waiting for phone connection...';

    let sessionId = 'session_' + Math.random().toString(36).substring(2, 11);
    try {
      let apiBase = (window.apiClient && window.apiClient.baseUrl) || '';
      if (apiBase) {
        const res = await fetch(`${apiBase.replace(/\/+$/, '')}/api/vendor-bills/scan-session`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            businessId: window.apiClient?.getUserBusinessId() || 'default-biz'
          })
        });
        if (res.ok) {
          const data = await res.json();
          if (data && data.sessionId) sessionId = data.sessionId;
        }
      }
    } catch (_) {}

    this.activeSessionId = sessionId;

    // 2. Build mobile URL using window.location.origin
    const mobileUrl = `${window.location.origin}/#mobile-scan=${sessionId}`;

    // 3. Render QR Code (using clean SVG API with fallback)
    const qrApiUrl = `https://api.qrserver.com/v1/create-qr-code/?size=200x200&margin=4&data=${encodeURIComponent(mobileUrl)}`;
    if (qrContainer) {
      qrContainer.innerHTML = `
        <div style="background:white;padding:12px;border-radius:12px;display:inline-block;box-shadow:0 4px 12px rgba(0,0,0,0.1);">
          <img src="${qrApiUrl}" alt="Scan QR Code" style="width:200px;height:200px;display:block;">
        </div>
        <p style="margin-top:12px;font-size:12px;color:var(--sb-muted-text);">Point phone camera at this QR code to open mobile scanner</p>
      `;
    }

    // 4. Start polling for mobile scan completion
    this.startPairingPoll(sessionId);
  }

  closeDesktopQRPairing() {
    if (this.pollInterval) {
      clearInterval(this.pollInterval);
      this.pollInterval = null;
    }
    const modal = document.getElementById('vb-qr-modal');
    if (modal && modal.open) modal.close();
  }

  startPairingPoll(sessionId) {
    if (this.pollInterval) clearInterval(this.pollInterval);

    const handleStorageEvent = (e) => {
      if (e.key === `stashbook_scan_session_${sessionId}`) {
        try {
          const payload = JSON.parse(e.newValue);
          if (payload && payload.status === 'ready' && payload.billData) {
            if (this.pollInterval) clearInterval(this.pollInterval);
            this.pollInterval = null;
            window.removeEventListener('storage', handleStorageEvent);
            this.closeDesktopQRPairing();
            this.openReviewModal(payload.billData, payload.storageUrl || '');
            window.stashApp?.showToast('Vendor bill received from mobile scanner!', 'success');
          }
        } catch (_) {}
      }
    };
    window.addEventListener('storage', handleStorageEvent);

    let apiBase = (window.apiClient && window.apiClient.baseUrl) || '';
    if (!apiBase) return;

    this.pollInterval = setInterval(async () => {
      try {
        const res = await fetch(`${apiBase.replace(/\/+$/, '')}/api/vendor-bills/scan-session/${sessionId}`);
        if (!res.ok) return;

        const data = await res.json();
        const statusText = document.getElementById('vb-qr-status-text');

        if (data.status === 'phone_connected' && statusText) {
          statusText.innerHTML = '📱 <strong>Phone connected!</strong> Capturing invoice...';
        } else if (data.status === 'bill_captured' && statusText) {
          statusText.innerHTML = '⚡ <strong>Bill captured!</strong> AI is reading vendor bill...';
        } else if (data.status === 'ready' && data.billData) {
          clearInterval(this.pollInterval);
          this.pollInterval = null;
          window.removeEventListener('storage', handleStorageEvent);
          this.closeDesktopQRPairing();

          this.openReviewModal(data.billData, data.storageUrl || '');
          window.stashApp?.showToast('Vendor bill received from mobile scanner!', 'success');
        }
      } catch (_) {}
    }, 2000);
  }

  async completePairingSession(sessionId, extracted, storageUrl) {
    let synced = false;
    try {
      localStorage.setItem(`stashbook_scan_session_${sessionId}`, JSON.stringify({
        billData: extracted,
        storageUrl: storageUrl,
        status: 'ready'
      }));
      synced = true;
    } catch (_) {}

    let apiBase = (window.apiClient && window.apiClient.baseUrl) || '';
    if (!apiBase) return synced;

    try {
      const res = await fetch(`${apiBase.replace(/\/+$/, '')}/api/vendor-bills/scan-session/${sessionId}/complete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          billData: extracted,
          storageUrl: storageUrl,
          status: 'ready'
        })
      });
      if (res.ok) synced = true;
    } catch (e) {
      console.warn('[VendorBillScanner] Complete pairing error:', e.message);
    }
    return synced;
  }

  openMobileScannerFromPairing(token) {
    this.activeSessionId = token;
    window.stashApp?.showToast('Connected to Desktop StashBook session!', 'info');
    this.openScannerModal();
  }

  // ─── UI HELPERS ────────────────────────────────────────────────────────────
  showProcessingModal() {
    const m = document.getElementById('vb-processing-modal');
    if (m) {
      m.showModal();
      clearTimeout(this._processingWatchdog);
      this._processingWatchdog = setTimeout(() => {
        if (m && m.open) {
          m.close();
          window.stashApp?.showToast('Processing took too long. Please take a clearer photo or try again.', 'warning');
        }
      }, 35000);
    }
  }

  hideProcessingModal() {
    clearTimeout(this._processingWatchdog);
    const m = document.getElementById('vb-processing-modal');
    if (m && m.open) m.close();
  }

  updateProcessingStep(stepText) {
    const el = document.getElementById('vb-processing-step-text');
    if (el) el.textContent = stepText;
  }

  resetScannerState() {
    this.capturedBlob = null;
    this.capturedDataUrl = null;
    const preview = document.getElementById('vb-scanner-preview');
    if (preview) preview.style.display = 'none';
  }
}

window.vendorBillScanner = new VendorBillScanner();
if (document.readyState === 'loading') {
  window.addEventListener('DOMContentLoaded', () => {
    window.vendorBillScanner.init();
  });
} else {
  window.vendorBillScanner.init();
}
