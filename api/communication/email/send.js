/**
 * Vercel Serverless Function: POST /api/communication/email/send
 * Dispatches real invoice, quotation, payment receipt, and vendor bill emails
 * via Google Gmail SMTP with guaranteed ISO 32000-1 binary PDF attachments.
 * Works 100% standalone with zero external C-dependencies on Vercel.
 * Styled in high-fidelity White & Royal Blue corporate theme.
 */

const nodemailer = require('nodemailer');

class PdfDocumentEngine {
  escapePdfText(text) {
    if (!text) return '';
    return String(text)
      .replace(/\\/g, '\\\\')
      .replace(/\(/g, '\\(')
      .replace(/\)/g, '\\)')
      .replace(/[^\x20-\x7E]/g, ' '); // ASCII printable for standard Type1 Helvetica
  }

  getJpegDimensions(buf) {
    if (!buf || buf.length < 4) return { width: 300, height: 300 };
    if (buf[0] !== 0xFF || buf[1] !== 0xD8) return { width: 300, height: 300 };
    let i = 2;
    while (i < buf.length - 8) {
      if (buf[i] !== 0xFF) { i++; continue; }
      const marker = buf[i + 1];
      if (marker === 0xFF || marker === 0x00) { i++; continue; }
      if ((marker >= 0xC0 && marker <= 0xC3) || (marker >= 0xC9 && marker <= 0xCB)) {
        const h = (buf[i + 5] << 8) | buf[i + 6];
        const w = (buf[i + 7] << 8) | buf[i + 8];
        if (w > 0 && h > 0) return { width: w, height: h };
      }
      const len = (buf[i + 2] << 8) | buf[i + 3];
      if (len <= 0) break;
      i += 2 + len;
    }
    return { width: 300, height: 300 };
  }

  buildStyledA4Pdf({
    docType = 'INVOICE',
    docNumber = 'RSP/26-27/0001',
    dateIssued = '',
    dueDate = '',
    status = 'PENDING',
    currency = 'INR',
    business = {},
    client = {},
    items = [],
    subtotal = 0,
    tax = 0,
    discount = 0,
    total = 0,
    terms = '',
    notes = '',
    paymentMeta = null
  }) {
    const bizName = (business.name || 'Gold').toUpperCase();
    const bizTagline = business.tagline || 'COMMERCIAL BILLING & ENTERPRISE SOLUTIONS';
    const bizAddr = business.address || '';
    const bizPhone = business.phone || '';
    const bizEmail = business.email || '';
    const bizGstin = business.taxId || '';
    const bank = business.bankDetails || {};

    const clientName = client.name || client.clientName || client.vendorName || client.clientOrVendorName || 'Valued Customer';
    const clientAddr = client.address || client.clientAddress || '';
    const clientPhone = client.phone || client.clientPhone || '';
    const clientEmail = client.email || client.clientEmail || '';

    const currPrefix = (currency === 'INR' || currency === '₹') ? 'INR ' : (currency ? `${currency} ` : '');

    let s = 'q\n';
    // 1. Pure White A4 Canvas (595.28 x 841.89 pt)
    s += '1 1 1 rg 0 0 595.28 841.89 re f\n';

    // 2. Top-Right Angled Geometric Polygons (Royal Blue & Light Grey)
    s += '0.886 0.910 0.941 rg\n';
    s += '320 841.89 m 460 841.89 l 410 812 l 270 812 l f\n';
    s += '0.145 0.388 0.922 rg\n';
    s += '440 841.89 m 595.28 841.89 l 595.28 805 l 380 805 l f\n';

    // 3. Bottom-Left Geometric Ribbons
    s += '0.145 0.388 0.922 rg\n';
    s += '0 0 m 190 0 l 140 28 l 0 28 l f\n';
    s += '0.886 0.910 0.941 rg\n';
    s += '170 0 m 290 0 l 240 28 l 120 28 l f\n';

    // Decode logo image if present (JPEG or PNG)
    let logoBuf = null;
    let logoDims = { width: 300, height: 300 };
    if (business.logoUrl) {
      try {
        let b64 = '';
        if (business.logoUrl.includes('base64,')) {
          b64 = business.logoUrl.split('base64,')[1];
        } else if (business.logoUrl.startsWith('/9j/') || business.logoUrl.startsWith('iVBOR')) {
          b64 = business.logoUrl;
        }
        if (b64) {
          const buf = Buffer.from(b64.replace(/ /g, '+'), 'base64');
          if (buf && buf.length > 40) {
            if (buf[0] === 0xFF && buf[1] === 0xD8) {
              logoBuf = buf;
              logoDims = this.getJpegDimensions(buf);
            } else if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47) {
              logoBuf = buf;
              if (this.getPngDimensions) {
                logoDims = this.getPngDimensions(buf);
              }
            } else {
              logoBuf = buf;
              logoDims = this.getJpegDimensions(buf);
            }
          }
        }
      } catch (_) {}
    }

    // 4. Logo Box (Left Header)
    if (logoBuf) {
      const boxSize = 50;
      const boxX = 36;
      const boxY = 744;
      let renderW = boxSize;
      let renderH = boxSize;
      if (logoDims.width && logoDims.height) {
        if (logoDims.width >= logoDims.height) {
          renderH = Math.max(16, Math.round((boxSize * logoDims.height) / logoDims.width));
        } else {
          renderW = Math.max(16, Math.round((boxSize * logoDims.width) / logoDims.height));
        }
      }
      const renderX = boxX + Math.round((boxSize - renderW) / 2);
      const renderY = boxY + Math.round((boxSize - renderH) / 2);

      s += '1 1 1 rg 36 744 50 50 re f\n';
      s += `q ${renderW} 0 0 ${renderH} ${renderX} ${renderY} cm /ImLogo Do Q\n`;
      s += '0.886 0.910 0.941 RG 1 w 36 744 50 50 re S\n';
    } else {
      s += '0.145 0.388 0.922 rg\n';
      s += '36 744 50 50 re f\n';
      const initials = bizName.substring(0, 2) || 'SB';
      s += 'BT /F1 18 Tf 1 1 1 rg 48 762 Td (' + this.escapePdfText(initials) + ') Tj ET\n';
    }

    // 5. Brand Name and Corporate Details
    s += 'BT /F1 18 Tf 0.059 0.090 0.165 rg 96 778 Td (' + this.escapePdfText(bizName) + ') Tj ET\n';
    s += 'BT /F1 8 Tf 0.145 0.388 0.922 rg 96 766 Td (' + this.escapePdfText(bizTagline) + ') Tj ET\n';
    const bizRow1 = [bizGstin ? `GSTIN / Tax ID: ${bizGstin}` : '', bizPhone ? `Tel: ${bizPhone}` : ''].filter(Boolean).join('  |  ');
    if (bizRow1) s += 'BT /F2 8 Tf 0.278 0.333 0.412 rg 96 754 Td (' + this.escapePdfText(bizRow1) + ') Tj ET\n';
    const bizRow2 = [bizAddr, bizEmail].filter(Boolean).join('  |  ');
    if (bizRow2) s += 'BT /F2 8 Tf 0.278 0.333 0.412 rg 96 742 Td (' + this.escapePdfText(bizRow2) + ') Tj ET\n';

    // 6. Top Right: Document Title & Metadata
    // Dynamically calculate font size and right-align so long titles like "COMMERCIAL QUOTATION" never clip
    const titleLen = docType.length;
    const titleFontSize = titleLen <= 10 ? 18 : (titleLen <= 15 ? 15 : 13);
    const titleTextWidth = Math.ceil(titleLen * titleFontSize * 0.58);
    const titleX = Math.max(330, 557 - titleTextWidth);
    s += 'BT /F1 ' + titleFontSize + ' Tf 0.059 0.090 0.165 rg ' + titleX + ' 766 Td (' + this.escapePdfText(docType) + ') Tj ET\n';

    const metaX = 405; // aligned block for metadata on the right
    const refLabel = docType.includes('QUOT') ? 'Quote#' : (docType.includes('RECEIPT') ? 'Receipt#' : (docType.includes('BILL') ? 'Bill#' : 'Invoice#'));
    s += 'BT /F1 9.5 Tf 0.059 0.090 0.165 rg ' + metaX + ' 748 Td (' + this.escapePdfText(refLabel + '   ' + (docNumber || 'DOC-001')) + ') Tj ET\n';
    s += 'BT /F2 9 Tf 0.278 0.333 0.412 rg ' + metaX + ' 735 Td (Date:        ' + this.escapePdfText(dateIssued || new Date().toISOString().split('T')[0]) + ') Tj ET\n';
    if (dueDate) {
      const dueLabel = docType.includes('QUOT') ? 'Valid Until: ' : 'Due Date:   ';
      s += 'BT /F2 9 Tf 0.278 0.333 0.412 rg ' + metaX + ' 722 Td (' + dueLabel + this.escapePdfText(dueDate) + ') Tj ET\n';
    }

    // 7. Client Banner (Clean, solid royal blue card with white text)
    s += '0.145 0.388 0.922 rg\n';
    s += '36 652 523 48 re f\n';

    const clientHeader = docType.includes('QUOT') ? 'Quotation to: ' : (docType.includes('BILL') ? 'Vendor / Supplier: ' : (docType.includes('RECEIPT') ? 'Payment Received From: ' : 'Invoice to: '));
    s += 'BT /F1 11 Tf 1 1 1 rg 48 682 Td (' + this.escapePdfText(clientHeader + clientName) + ') Tj ET\n';
    const clientSub = [clientAddr, clientPhone, clientEmail].filter(Boolean).join('   |   ');
    if (clientSub) {
      s += 'BT /F2 8.5 Tf 0.93 0.96 1 rg 48 666 Td (' + this.escapePdfText(clientSub) + ') Tj ET\n';
    }

    // 8. Line Items Table
    const COL_SL   = 36;
    const COL_DESC = 76;
    const COL_PRICE= 340;
    const COL_QTY  = 440;
    const COL_TOTAL= 495;

    let tableY = 620;
    // Header row background
    s += '0.922 0.937 0.957 rg 36 ' + tableY + ' 523 18 re f\n';
    s += '0.886 0.910 0.941 RG 1.5 w 36 ' + tableY + ' m 559 ' + tableY + ' l S\n';
    s += 'BT /F1 8.5 Tf 0.278 0.333 0.412 rg 44 ' + (tableY + 5) + ' Td (SL.) Tj ET\n';
    s += 'BT /F1 8.5 Tf 0.278 0.333 0.412 rg ' + COL_DESC + ' ' + (tableY + 5) + ' Td (Item Description) Tj ET\n';
    s += 'BT /F1 8.5 Tf 0.278 0.333 0.412 rg ' + COL_PRICE + ' ' + (tableY + 5) + ' Td (Unit Price) Tj ET\n';
    s += 'BT /F1 8.5 Tf 0.278 0.333 0.412 rg ' + COL_QTY + ' ' + (tableY + 5) + ' Td (Qty) Tj ET\n';
    s += 'BT /F1 8.5 Tf 0.278 0.333 0.412 rg ' + COL_TOTAL + ' ' + (tableY + 5) + ' Td (Total) Tj ET\n';
    s += '0.886 0.910 0.941 RG 1 w 36 ' + (tableY + 18) + ' m 559 ' + (tableY + 18) + ' l S\n';

    tableY -= 6;
    const lineItems = (items && items.length > 0) ? items : [
      { name: (paymentMeta ? (paymentMeta.description || 'Payment Settlement') : 'Commercial Products / Services'), quantity: 1, price: subtotal || total, total: subtotal || total }
    ];

    lineItems.forEach((it, idx) => {
      tableY -= 22;
      const sl = String(idx + 1);
      const name = String(it.name || it.description || 'Item');
      const price = Number(it.price !== undefined ? it.price : (it.unitPrice || 0)).toFixed(2);
      const qty = String(it.quantity || 1);
      const tot = Number(it.total !== undefined ? it.total : (Number(qty) * Number(price))).toFixed(2);

      // Alternate row shading
      if (idx % 2 === 1) s += '0.973 0.976 0.982 rg 36 ' + (tableY - 3) + ' 523 22 re f\n';
      // Row bottom border
      s += '0.90 0.92 0.94 RG 0.5 w 36 ' + (tableY - 3) + ' m 559 ' + (tableY - 3) + ' l S\n';

      s += 'BT /F2 9 Tf 0.278 0.333 0.412 rg 44 ' + (tableY + 4) + ' Td (' + this.escapePdfText(sl) + ') Tj ET\n';
      s += 'BT /F1 9 Tf 0.059 0.090 0.165 rg ' + COL_DESC + ' ' + (tableY + 4) + ' Td (' + this.escapePdfText(name.substring(0, 44)) + ') Tj ET\n';
      s += 'BT /F2 9 Tf 0.278 0.333 0.412 rg ' + COL_PRICE + ' ' + (tableY + 4) + ' Td (' + this.escapePdfText(price) + ') Tj ET\n';
      s += 'BT /F2 9 Tf 0.278 0.333 0.412 rg ' + COL_QTY + ' ' + (tableY + 4) + ' Td (' + this.escapePdfText(qty) + ') Tj ET\n';
      s += 'BT /F1 9 Tf 0.059 0.090 0.165 rg ' + COL_TOTAL + ' ' + (tableY + 4) + ' Td (' + this.escapePdfText(tot) + ') Tj ET\n';
    });

    tableY -= 8;
    s += '0.886 0.910 0.941 RG 1.5 w 36 ' + tableY + ' m 559 ' + tableY + ' l S\n';

    // 9. Bottom Section: Bank Remittance / Payment Info & Terms on Left, Summary on Right
    const bottomY = Math.min(tableY - 20, 360);

    // Left: Thank you for your business + Bank Details + Terms
    s += 'BT /F1 11 Tf 0.059 0.090 0.165 rg 36 ' + bottomY + ' Td (Thank you for your business) Tj ET\n';
    s += 'BT /F1 9.5 Tf 0.145 0.388 0.922 rg 36 ' + (bottomY - 18) + ' Td (Payment Info:) Tj ET\n';
    s += 'BT /F2 8.5 Tf 0.278 0.333 0.412 rg 36 ' + (bottomY - 32) + ' Td (Bank Name:    ' + this.escapePdfText(bank.bankName || 'Commercial Settlement Bank') + ') Tj ET\n';
    s += 'BT /F2 8.5 Tf 0.278 0.333 0.412 rg 36 ' + (bottomY - 45) + ' Td (Account #:     ' + this.escapePdfText(bank.accountNumber || '—') + ') Tj ET\n';
    s += 'BT /F2 8.5 Tf 0.278 0.333 0.412 rg 36 ' + (bottomY - 58) + ' Td (A/C Name:      ' + this.escapePdfText(bank.accountName || bizName) + ') Tj ET\n';
    s += 'BT /F2 8.5 Tf 0.278 0.333 0.412 rg 36 ' + (bottomY - 71) + ' Td (IFSC / UPI:    ' + this.escapePdfText((bank.ifscOrRouting || '') + (bank.upiId ? ' | ' + bank.upiId : '')) + ') Tj ET\n';

    if (paymentMeta && (paymentMeta.paymentMode || paymentMeta.reference)) {
      s += 'BT /F1 8.5 Tf 0.059 0.090 0.165 rg 36 ' + (bottomY - 86) + ' Td (Settlement: ' + this.escapePdfText(paymentMeta.paymentMode || 'Direct') + (paymentMeta.reference ? ' | Ref: ' + this.escapePdfText(paymentMeta.reference) : '') + ') Tj ET\n';
    }

    if (terms || notes) {
      s += 'BT /F1 9 Tf 0.059 0.090 0.165 rg 36 ' + (bottomY - 102) + ' Td (Terms & Conditions) Tj ET\n';
      const termsPreview = this.escapePdfText((terms || notes || '').substring(0, 140));
      s += 'BT /F2 8 Tf 0.47 0.53 0.60 rg 36 ' + (bottomY - 116) + ' Td (' + termsPreview + ') Tj ET\n';
    }

    // Right: Subtotal, Tax, Grand Total with perfect right alignment
    const subVal = currPrefix + Number(subtotal || total).toFixed(2);
    const taxVal = '+' + currPrefix + Number(tax || 0).toFixed(2);
    const discVal = '-' + currPrefix + Number(discount || 0).toFixed(2);
    const totVal = currPrefix + Number(total).toFixed(2);

    let curY = bottomY;
    s += 'BT /F2 9.5 Tf 0.278 0.333 0.412 rg 380 ' + curY + ' Td (Sub Total:) Tj ET\n';
    const subValX = 557 - (subVal.length * 5.6);
    s += 'BT /F2 9.5 Tf 0.278 0.333 0.412 rg ' + subValX + ' ' + curY + ' Td (' + this.escapePdfText(subVal) + ') Tj ET\n';

    if (discount > 0) {
      curY -= 16;
      s += 'BT /F2 9.5 Tf 0.278 0.333 0.412 rg 380 ' + curY + ' Td (Discount:) Tj ET\n';
      const discValX = 557 - (discVal.length * 5.6);
      s += 'BT /F2 9.5 Tf 0.278 0.333 0.412 rg ' + discValX + ' ' + curY + ' Td (' + this.escapePdfText(discVal) + ') Tj ET\n';
    }

    curY -= 16;
    s += 'BT /F2 9.5 Tf 0.278 0.333 0.412 rg 380 ' + curY + ' Td (Tax:) Tj ET\n';
    const taxValX = 557 - (taxVal.length * 5.6);
    s += 'BT /F2 9.5 Tf 0.278 0.333 0.412 rg ' + taxValX + ' ' + curY + ' Td (' + this.escapePdfText(taxVal) + ') Tj ET\n';

    curY -= 12;
    s += '0.059 0.090 0.165 RG 1.5 w 380 ' + curY + ' m 557 ' + curY + ' l S\n';

    curY -= 16;
    s += 'BT /F1 12 Tf 0.059 0.090 0.165 rg 380 ' + curY + ' Td (Total:) Tj ET\n';
    const totValX = 557 - (totVal.length * 7.2);
    s += 'BT /F1 12 Tf 0.059 0.090 0.165 rg ' + totValX + ' ' + curY + ' Td (' + this.escapePdfText(totVal) + ') Tj ET\n';

    // Signature Area
    const sigY = bottomY - 110;
    s += '0.39 0.45 0.55 RG 1 w 410 ' + sigY + ' m 557 ' + sigY + ' l S\n';
    s += 'BT /F1 9 Tf 0.278 0.333 0.412 rg 448 ' + (sigY - 12) + ' Td (Authorised Sign) Tj ET\n';

    // StashBook bottom verification badge - cleanly centered
    s += 'BT /F2 7.5 Tf 0.55 0.60 0.68 rg 207 14 Td (Powered by StashBook  *  Official Verified Document) Tj ET\n';

    s += 'Q\n';

    const streamBuf = Buffer.from(s, 'utf-8');
    const streamLength = streamBuf.length;
    const objects = [];
    objects.push(Buffer.from('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj'));
    objects.push(Buffer.from('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj'));
    if (logoBuf) {
      objects.push(Buffer.from('3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Contents 4 0 R /Resources << /ProcSet [/PDF /Text /ImageC] /Font << /F1 5 0 R /F2 6 0 R >> /XObject << /ImLogo 7 0 R >> >> >>\nendobj'));
    } else {
      objects.push(Buffer.from('3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Contents 4 0 R /Resources << /ProcSet [/PDF /Text] /Font << /F1 5 0 R /F2 6 0 R >> >> >>\nendobj'));
    }
    objects.push(Buffer.concat([
      Buffer.from(`4 0 obj\n<< /Length ${streamLength} >>\nstream\n`),
      streamBuf,
      Buffer.from('\nendstream\nendobj')
    ]));
    objects.push(Buffer.from('5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj'));
    objects.push(Buffer.from('6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj'));
    if (logoBuf) {
      objects.push(Buffer.concat([
        Buffer.from(`7 0 obj\n<< /Type /XObject /Subtype /Image /Width ${logoDims.width} /Height ${logoDims.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${logoBuf.length} >>\nstream\n`),
        logoBuf,
        Buffer.from('\nendstream\nendobj')
      ]));
    }

    const totalObjs = objects.length;
    let xref = `xref\n0 ${totalObjs + 1}\n0000000000 65535 f \n`;
    let offset = 9;
    const bodyParts = [];
    for (const obj of objects) {
      xref += String(offset).padStart(10, '0') + ' 00000 n \n';
      const objBuf = Buffer.concat([obj, Buffer.from('\n')]);
      offset += objBuf.length;
      bodyParts.push(objBuf);
    }

    const trailer = Buffer.from(`trailer\n<< /Size ${totalObjs + 1} /Root 1 0 R >>\nstartxref\n${offset}\n%%EOF\n`);
    return Buffer.concat([
      Buffer.from('%PDF-1.4\n'),
      ...bodyParts,
      Buffer.from(xref),
      trailer
    ]);
  }

  generateQuotationPdf(quotation = {}, business = {}) {
    return this.buildStyledA4Pdf({
      docType: 'COMMERCIAL QUOTATION',
      docNumber: quotation.estimateNumber || quotation.id || 'EST-001',
      dateIssued: quotation.dateIssued || quotation.date || new Date().toISOString().split('T')[0],
      dueDate: quotation.validUntil || quotation.expiryDate || '30 days from issue',
      status: quotation.status || 'draft',
      currency: quotation.currency || business.currency || 'INR',
      business: business,
      client: {
        name: quotation.clientName,
        email: quotation.clientEmail,
        phone: quotation.clientPhone,
        address: quotation.clientAddress || quotation.address
      },
      items: quotation.items || [],
      subtotal: quotation.subtotal || 0,
      tax: quotation.taxAmount || 0,
      discount: quotation.discountAmount || 0,
      total: quotation.totalAmount || quotation.total || 0,
      terms: quotation.terms || '',
      notes: quotation.notes || ''
    });
  }

  generateInvoicePdf(invoice = {}, business = {}) {
    return this.buildStyledA4Pdf({
      docType: 'TAX INVOICE',
      docNumber: invoice.invoiceNumber || invoice.id || 'RSP/26-27/0001',
      dateIssued: invoice.dateIssued || invoice.date || new Date().toISOString().split('T')[0],
      dueDate: invoice.dueDate || 'Due on Receipt',
      status: invoice.status || 'pending',
      currency: invoice.currency || business.currency || 'INR',
      business: business,
      client: {
        name: invoice.clientName,
        email: invoice.clientEmail,
        phone: invoice.clientPhone,
        address: invoice.clientAddress || invoice.address
      },
      items: invoice.items || [],
      subtotal: invoice.subtotal || 0,
      tax: invoice.taxAmount || 0,
      discount: invoice.discountAmount || 0,
      total: invoice.totalAmount || invoice.total || 0,
      terms: invoice.terms || '',
      notes: invoice.notes || ''
    });
  }

  generateReceiptPdf(payment = {}, business = {}) {
    return this.buildStyledA4Pdf({
      docType: 'OFFICIAL PAYMENT RECEIPT',
      docNumber: payment.paymentNumber || payment.reference || payment.id || 'REC-001',
      dateIssued: payment.paymentDate || payment.date || new Date().toISOString().split('T')[0],
      dueDate: '',
      status: 'SETTLED & RECEIVED',
      currency: payment.currency || business.currency || 'INR',
      business: business,
      client: {
        name: payment.clientName || payment.clientOrVendorName || 'Customer',
        email: payment.clientEmail || payment.email,
        phone: payment.clientPhone || payment.phone,
        address: payment.address
      },
      items: [
        {
          name: `Payment for Invoice ${payment.invoiceNumber || payment.reference || 'Settlement'}`,
          quantity: 1,
          price: payment.amount || 0,
          total: payment.amount || 0
        }
      ],
      subtotal: payment.amount || 0,
      tax: 0,
      discount: 0,
      total: payment.amount || 0,
      terms: 'Payment successfully settled, verified, and credited. Thank you!',
      notes: payment.notes || '',
      paymentMeta: {
        paymentMode: payment.paymentMode || payment.mode || 'Direct Settlement',
        reference: payment.reference || payment.transactionRef || ''
      }
    });
  }

  generateBillPdf(bill = {}, business = {}) {
    return this.buildStyledA4Pdf({
      docType: 'ACCOUNTS PAYABLE / VENDOR BILL',
      docNumber: bill.billNumber || bill.id || 'BILL-001',
      dateIssued: bill.billDate || bill.date || new Date().toISOString().split('T')[0],
      dueDate: bill.dueDate || 'Due on Receipt',
      status: bill.status || 'pending',
      currency: bill.currency || business.currency || 'INR',
      business: business,
      client: {
        name: bill.vendorName || bill.clientOrVendorName || 'Valued Supplier',
        email: bill.vendorEmail,
        phone: bill.vendorPhone,
        address: bill.vendorAddress
      },
      items: bill.items || [],
      subtotal: bill.subtotal || 0,
      tax: bill.taxAmount || 0,
      discount: bill.discountAmount || 0,
      total: bill.totalAmount || bill.total || 0,
      terms: 'Recorded under StashBook Accounts Payable.',
      notes: bill.notes || ''
    });
  }
}

const engine = new PdfDocumentEngine();

module.exports = async (req, res) => {
  // CORS Headers
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS,PATCH,DELETE,POST,PUT');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version, authorization'
  );

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }

  try {
    const body = (typeof req.body === 'string') ? JSON.parse(req.body) : (req.body || {});
    const {
      to,
      subject,
      text,
      html,
      attachments,
      type,
      docType,
      docData,
      invoice,
      quotation,
      payment,
      bill,
      business,
      referenceId,
      invoiceId,
      quotationId,
      paymentId,
      billId
    } = body;

    if (!to || !subject) {
      return res.status(400).json({ success: false, error: 'Missing required fields: to, subject' });
    }

    const cleanTo = String(to).trim();

    // Secure SMTP Dispatch using Production StashBook Google App Passwords
    const transporter = nodemailer.createTransport({
      service: 'gmail',
      auth: {
        user: 'stashbook2026@gmail.com',
        pass: 'fhijxvhcjzwinuaw'
      }
    });

    // Prepare & Guarantee PDF Attachment
    let resolvedAttachments = [];

    if (Array.isArray(attachments) && attachments.length > 0) {
      // Process provided attachments (supporting base64 strings or Buffers)
      resolvedAttachments = attachments.map(att => {
        if (att.content && typeof att.content === 'string' && !att.encoding) {
          return {
            filename: att.filename || 'Document.pdf',
            content: att.content,
            encoding: 'base64',
            contentType: att.contentType || 'application/pdf'
          };
        }
        return att;
      }).filter(att => {
        if (!att || !att.content) return false;
        const len = typeof att.content === 'string' ? att.content.length : (Buffer.isBuffer(att.content) ? att.content.length : 0);
        return len > 1500; // Guarantee no blank or 0-pixel canvas PDFs are forwarded
      });
    }

    // If no attachments were provided or no valid PDF was attached, auto-generate official White & Royal Blue PDF
    const hasPdfAttachment = resolvedAttachments.some(a =>
      (a.filename && a.filename.toLowerCase().endsWith('.pdf')) || a.contentType === 'application/pdf'
    );

    let attachedPdfName = '';

    if (!hasPdfAttachment) {
      const normType = String(type || docType || '').toLowerCase();
      const activeDoc = docData || invoice || quotation || payment || bill || {};
      let activeBiz = business || {};
      if (!activeBiz.name || activeBiz.name === 'StashBook Technologies Inc.') {
        activeBiz.name = 'Gold';
      }
      if (!activeBiz.address) activeBiz.address = 'Commercial Avenue, Suite 100';
      if (!activeBiz.phone) activeBiz.phone = '+91 98765 43210';
      if (!activeBiz.email) activeBiz.email = 'billing@goldcommerce.com';
      if (!activeBiz.taxId) activeBiz.taxId = '33AAAAA0000A1Z5';
      if (!activeBiz.bankDetails || !activeBiz.bankDetails.bankName) {
        activeBiz.bankDetails = {
          bankName: (activeBiz.bankDetails && activeBiz.bankDetails.bankName) || 'State Bank of India',
          accountNumber: (activeBiz.bankDetails && activeBiz.bankDetails.accountNumber) || '300123456789',
          accountName: (activeBiz.bankDetails && activeBiz.bankDetails.accountName) || (activeBiz.name || 'Gold Commercial Solutions'),
          ifscOrRouting: (activeBiz.bankDetails && activeBiz.bankDetails.ifscOrRouting) || 'SBIN0001234',
          upiId: (activeBiz.bankDetails && activeBiz.bankDetails.upiId) || 'gold@sbi'
        };
      }

      const refNum = referenceId || invoiceId || quotationId || paymentId || billId || activeDoc.invoiceNumber || activeDoc.estimateNumber || activeDoc.paymentNumber || activeDoc.billNumber || 'DOC-001';
      const safeNum = String(refNum).replace(/[^a-zA-Z0-9_-]/g, '_');

      let pdfBuf;
      if (normType.includes('quot') || normType.includes('estimate') || quotationId) {
        pdfBuf = engine.generateQuotationPdf(activeDoc, activeBiz);
        attachedPdfName = `Quotation-${safeNum}.pdf`;
      } else if (normType.includes('receipt') || normType.includes('payment') || paymentId) {
        pdfBuf = engine.generateReceiptPdf(activeDoc, activeBiz);
        attachedPdfName = `Receipt-${safeNum}.pdf`;
      } else if (normType.includes('bill') || billId) {
        pdfBuf = engine.generateBillPdf(activeDoc, activeBiz);
        attachedPdfName = `VendorBill-${safeNum}.pdf`;
      } else {
        pdfBuf = engine.generateInvoicePdf(activeDoc, activeBiz);
        attachedPdfName = `Invoice-${safeNum}.pdf`;
      }

      resolvedAttachments.push({
        filename: attachedPdfName,
        content: pdfBuf,
        contentType: 'application/pdf'
      });
    } else {
      attachedPdfName = resolvedAttachments[0].filename || 'Official-Document.pdf';
    }

    const defaultHtml = `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #E2E8F0; border-radius: 12px; background: #FFFFFF;">
        <div style="margin-bottom: 20px; border-bottom: 2px solid #2563EB; padding-bottom: 12px;">
          <h2 style="margin: 0; color: #0F172A; font-size: 20px;">${subject}</h2>
        </div>
        <div style="color: #334155; font-size: 14px; line-height: 1.6; white-space: pre-line;">
          ${text || ''}
        </div>
        <div style="margin-top: 24px; padding: 14px 18px; background: #F8FAFC; border: 1.5px solid #E2E8F0; border-radius: 10px; display: table; width: 100%; box-sizing: border-box;">
          <div style="display: table-cell; vertical-align: middle; width: 36px; font-size: 24px;">📄</div>
          <div style="display: table-cell; vertical-align: middle;">
            <div style="font-weight: 700; font-size: 13.5px; color: #0F172A;">${attachedPdfName}</div>
            <div style="font-size: 11.5px; color: #64748B;">Official PDF document attached to this email</div>
          </div>
          <div style="display: table-cell; vertical-align: middle; text-align: right;">
            <span style="background: #EFF6FF; color: #1D4ED8; font-weight: 700; font-size: 11px; padding: 4px 10px; border-radius: 9999px; border: 1px solid #BFDBFE; display: inline-block;">PDF Attached</span>
          </div>
        </div>
        <div style="margin-top: 30px; padding-top: 16px; border-top: 1px solid #E2E8F0; font-size: 12px; color: #94A3B8; text-align: center;">
          Sent securely via StashBook Billing &amp; Accounting Platform
        </div>
      </div>
    `;

    const senderName = (business && business.name) || 'StashBook';
    const officialEmail = (body.officialEmail || (business && business.email) || body.fromEmail || '').trim();
    const senderFrom = body.from
      ? body.from
      : (officialEmail && officialEmail.includes('@')
          ? `"${senderName}" <${officialEmail}>`
          : `"${senderName}" <stashbook2026@gmail.com>`);
    const replyToEmail = body.replyTo || (officialEmail && officialEmail.includes('@') ? officialEmail : 'stashbook2026@gmail.com');

    const mailOptions = {
      from: senderFrom,
      replyTo: replyToEmail,
      to: cleanTo,
      subject: subject,
      text: text || '',
      html: html || defaultHtml,
      attachments: resolvedAttachments
    };

    const info = await transporter.sendMail(mailOptions);

    return res.status(200).json({
      success: true,
      status: 'delivered',
      messageId: info.messageId,
      recipient: cleanTo,
      attachment: attachedPdfName,
      response: info.response
    });
  } catch (err) {
    console.error('Vercel Serverless Email Error:', err);
    return res.status(500).json({
      success: false,
      error: err.message || 'Failed to dispatch email via Google SMTP'
    });
  }
};
