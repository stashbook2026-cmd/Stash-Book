/**
 * StashBook Multi-Page Workflow Manual PDF Generator
 * Generates an ISO 32000-1 (PDF 1.4) 4-page comprehensive manual for StashBook.
 */
const fs = require('fs');
const path = require('path');

function escapePdfText(text) {
  if (!text) return '';
  return String(text)
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)')
    .replace(/[^\x20-\x7E]/g, ' ');
}

class MultiPagePdfBuilder {
  constructor() {
    this.pages = [];
  }

  addPage(renderFn) {
    const stream = [];
    const ctx = {
      stream,
      // Coordinates: A4 is 595.28 pt wide x 841.89 pt high
      rect(x, y, w, h, r = 0, g = 0, b = 0, fill = true, stroke = false) {
        stream.push(`${r} ${g} ${b} ${fill ? 'rg' : 'RG'}`);
        stream.push(`${x} ${y} ${w} ${h} re ${fill ? (stroke ? 'B' : 'f') : 'S'}`);
      },
      text(str, x, y, size = 10, font = 'F2', r = 0.06, g = 0.09, b = 0.16) {
        stream.push(`BT /${font} ${size} Tf ${r} ${g} ${b} rg ${x} ${y} Td (${escapePdfText(str)}) Tj ET`);
      },
      line(x1, y1, x2, y2, w = 1, r = 0.88, g = 0.91, b = 0.94) {
        stream.push(`${r} ${g} ${b} RG ${w} w ${x1} ${y1} m ${x2} ${y2} l S`);
      }
    };

    // Draw white background
    ctx.rect(0, 0, 595.28, 841.89, 1, 1, 1, true, false);

    // Call page renderer
    renderFn(ctx);

    this.pages.push(stream.join('\n'));
  }

  build() {
    const numPages = this.pages.length;
    const objects = [];

    // Obj 1: Catalog
    objects.push(Buffer.from('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj'));

    // Obj 2: Pages
    const pageObjIds = [];
    for (let i = 0; i < numPages; i++) {
      pageObjIds.push(`${3 + i} 0 R`);
    }
    objects.push(Buffer.from(`2 0 obj\n<< /Type /Pages /Kids [${pageObjIds.join(' ')}] /Count ${numPages} >>\nendobj`));

    // Page objects: IDs 3 to 2 + numPages
    // Content stream objects: IDs 3 + numPages to 2 + 2*numPages
    const font1Id = 3 + 2 * numPages;
    const font2Id = 4 + 2 * numPages;

    for (let i = 0; i < numPages; i++) {
      const pageId = 3 + i;
      const contentId = 3 + numPages + i;
      objects.push(Buffer.from(
        `${pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Contents ${contentId} 0 R /Resources << /ProcSet [/PDF /Text] /Font << /F1 ${font1Id} 0 R /F2 ${font2Id} 0 R >> >> >>\nendobj`
      ));
    }

    // Content stream objects
    for (let i = 0; i < numPages; i++) {
      const contentId = 3 + numPages + i;
      const streamBuf = Buffer.from(`q\n${this.pages[i]}\nQ`, 'utf-8');
      objects.push(Buffer.concat([
        Buffer.from(`${contentId} 0 obj\n<< /Length ${streamBuf.length} >>\nstream\r\n`),
        streamBuf,
        Buffer.from('\r\nendstream\nendobj')
      ]));
    }

    // Fonts
    objects.push(Buffer.from(`${font1Id} 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj`));
    objects.push(Buffer.from(`${font2Id} 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj`));

    // Build xref table
    const totalObjs = objects.length;
    let xref = `xref\n0 ${totalObjs + 1}\n0000000000 65535 f \r\n`;
    let offset = 9; // length of '%PDF-1.4\n'
    const bodyParts = [];

    for (const obj of objects) {
      xref += String(offset).padStart(10, '0') + ' 00000 n \r\n';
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
}

function drawHeader(ctx, pageNum, totalPages, title, subtitle) {
  // Top brand banner
  ctx.rect(36, 804, 523, 4, 0.08, 0.58, 0.40, true, false); // Emerald accent
  ctx.text("STASHBOOK ENTERPRISE", 36, 786, 15, "F1", 0.06, 0.09, 0.16);
  ctx.text("COMMERCIAL OPERATIONAL & ARCHITECTURAL MANUAL", 36, 774, 8, "F1", 0.14, 0.38, 0.92);
  ctx.text(`PAGE ${pageNum} OF ${totalPages}`, 490, 786, 9, "F1", 0.40, 0.46, 0.54);
  ctx.line(36, 762, 559, 762, 1, 0.88, 0.91, 0.94);

  // Section Title Banner
  ctx.rect(36, 720, 523, 32, 0.95, 0.97, 0.99, true, false);
  ctx.rect(36, 720, 4, 32, 0.14, 0.38, 0.92, true, false);
  ctx.text(title, 48, 738, 12, "F1", 0.06, 0.09, 0.16);
  ctx.text(subtitle, 48, 726, 8.5, "F2", 0.39, 0.45, 0.55);
}

function drawFooter(ctx, pageNum, totalPages) {
  ctx.line(36, 36, 559, 36, 0.8, 0.88, 0.91, 0.94);
  ctx.text("StashBook ERP & Accounting System * Production Operational Guide * Confidential & Verified", 36, 24, 7.5, "F2", 0.47, 0.53, 0.60);
  ctx.text(`Page ${pageNum} / ${totalPages}`, 510, 24, 7.5, "F1", 0.20, 0.26, 0.34);
}

function drawSectionCard(ctx, x, y, w, h, title, icon = "»") {
  ctx.rect(x, y - h, w, h, 0.98, 0.99, 1.0, true, false);
  ctx.rect(x, y - h, w, h, 0.88, 0.91, 0.94, false, true);
  ctx.rect(x, y - 22, w, 22, 0.93, 0.95, 0.98, true, false);
  ctx.text(`${icon} ${title}`, x + 10, y - 15, 9.5, "F1", 0.09, 0.16, 0.28);
}

const builder = new MultiPagePdfBuilder();

// ─────────────────────────────────────────────────────────────
// PAGE 1: ARCHITECTURE & SECURITY APPROVAL WORKFLOW
// ─────────────────────────────────────────────────────────────
builder.addPage(ctx => {
  drawHeader(ctx, 1, 4, "1. MULTI-TENANT ARCHITECTURE & SECURITY AUTHORIZATION", "Shop Data Isolation, Administrator Approval Governance & Password Reset Protocols");

  // Card 1: Multi-Tenant Isolation
  let y = 700;
  drawSectionCard(ctx, 36, y, 523, 130, "A. Shop-Level Isolation & Database Governance");
  ctx.text("1. Dedicated Business Tenant Scoping:", 48, y - 38, 9, "F1");
  ctx.text("Every business entity, shop, branch, or franchise operates in complete logical isolation.", 48, y - 49, 8.5, "F2");
  ctx.text("All SQL queries across invoices, products, clients, expenses, and payments strictly filter by business_id.", 48, y - 60, 8.5, "F2");
  ctx.text("2. Row-Level Security (RLS) & PostgreSQL Persistence:", 48, y - 73, 9, "F1");
  ctx.text("Database policies guarantee that authenticated users only query their associated company schemas.", 48, y - 84, 8.5, "F2");
  ctx.text("No cross-shop leakage, ghost records, or dummy hardcoded data are permitted.", 48, y - 95, 8.5, "F2");
  ctx.text("3. Multi-Device State Synchronization:", 48, y - 108, 9, "F1");
  ctx.text("Active state is synchronized seamlessly between Web, Android APK, and REST API microservices.", 48, y - 119, 8.5, "F2");

  // Card 2: Security & Password Reset Approvals
  y = 550;
  drawSectionCard(ctx, 36, y, 523, 140, "B. Administrator Security & Password Reset Approval Protocol");
  ctx.text("1. Security Gating via Primary Administrator:", 48, y - 38, 9, "F1");
  ctx.text("Registration and credential recovery are protected by central administrator authorization.", 48, y - 49, 8.5, "F2");
  ctx.text("All password reset submissions generate an administrative dispatch to royalsparesdb2026@gmail.com.", 48, y - 60, 8.5, "F2");
  ctx.text("2. Cryptographic Token Generation & Expiry:", 48, y - 73, 9, "F1");
  ctx.text("Dual 256-bit cryptographic single-use tokens are generated for 'Accept' and 'Decline' actions.", 48, y - 84, 8.5, "F2");
  ctx.text("Each token is cryptographically hashed (SHA-256) and set to expire after exactly 48 hours.", 48, y - 95, 8.5, "F2");
  ctx.text("3. Exact IST Timestamps & Audit Log:", 48, y - 108, 9, "F1");
  ctx.text("Email request headers strictly utilize Asia/Kolkata (IST) timestamps (e.g., 17/10/2026, 01:40:28 PM IST).", 48, y - 119, 8.5, "F2");
  ctx.text("Zero tolerance for unapproved password resets or unauthenticated backdoor logins.", 48, y - 130, 8.5, "F2");

  // Card 3: Administrative Action Matrix
  y = 390;
  drawSectionCard(ctx, 36, y, 523, 145, "C. Administrative Decision State Machine");
  ctx.rect(48, y - 60, 240, 60, 0.95, 0.99, 0.96, true, false);
  ctx.rect(48, y - 60, 240, 60, 0.10, 0.65, 0.40, false, true);
  ctx.text("ACTION: ACCEPT RESET REQUEST", 58, y - 40, 8.5, "F1", 0.05, 0.45, 0.25);
  ctx.text("* Token validated in password_reset_requests", 58, y - 50, 7.5, "F2");
  ctx.text("* User status marked 'approved'", 58, y - 58, 7.5, "F2");
  ctx.text("* Secure credential update allowed", 58, y - 66, 7.5, "F2");

  ctx.rect(300, y - 60, 245, 60, 0.99, 0.95, 0.95, true, false);
  ctx.rect(300, y - 60, 245, 60, 0.85, 0.20, 0.20, false, true);
  ctx.text("ACTION: DECLINE / REJECT REQUEST", 310, y - 40, 8.5, "F1", 0.70, 0.15, 0.15);
  ctx.text("* Request status updated to 'rejected'", 310, y - 50, 7.5, "F2");
  ctx.text("* Token immediately rendered invalid", 310, y - 58, 7.5, "F2");
  ctx.text("* User notified of administrative denial", 310, y - 66, 7.5, "F2");

  ctx.text("4. Real-time Email Delivery Verification:", 48, y - 82, 9, "F1");
  ctx.text("Transactional emails are dispatched via enterprise SMTP (port 465/587) or Resend API fallback.", 48, y - 93, 8.5, "F2");
  ctx.text("All message deliveries are verified and registered into communication_logs in PostgreSQL.", 48, y - 104, 8.5, "F2");

  drawFooter(ctx, 1, 4);
});

// ─────────────────────────────────────────────────────────────
// PAGE 2: INVENTORY & STOCK LOCATION LIFECYCLE
// ─────────────────────────────────────────────────────────────
builder.addPage(ctx => {
  drawHeader(ctx, 2, 4, "2. INVENTORY & STOCK MANAGEMENT LIFECYCLE", "Master Catalog, Unit Conversions, Stock Location Integrity & Low Stock Thresholds");

  let y = 700;
  drawSectionCard(ctx, 36, y, 523, 140, "A. Inventory Item Master & Real Stock Accounting");
  ctx.text("1. Genuine Catalog Integrity:", 48, y - 38, 9, "F1");
  ctx.text("Only authentic products recorded by the business owner exist in the database.", 48, y - 49, 8.5, "F2");
  ctx.text("All dummy inventory samples ('Engine Oil 1L', 'Brake Pad', etc.) have been completely removed.", 48, y - 60, 8.5, "F2");
  ctx.text("2. Unit Conversions & Packaging Rules:", 48, y - 73, 9, "F1");
  ctx.text("Supports Multi-tier units: Roll, Meter, Box, Packet, Piece, Kg, Liter with automatic conversion.", 48, y - 84, 8.5, "F2");
  ctx.text("Line-item purchases and sales decrement actual inventory quantities based on defined base units.", 48, y - 95, 8.5, "F2");
  ctx.text("3. Automated COGS (Cost of Goods Sold) Tracking:", 48, y - 108, 9, "F1");
  ctx.text("Purchase cost is mapped to line items to allow accurate gross and net margin computations.", 48, y - 119, 8.5, "F2");
  ctx.text("Every sold item links to its catalog purchase price or recent vendor bill entry.", 48, y - 130, 8.5, "F2");

  y = 540;
  drawSectionCard(ctx, 36, y, 523, 140, "B. Stock Location Verification & Dynamic Location Binding");
  ctx.text("1. Clean Location Directory:", 48, y - 38, 9, "F1");
  ctx.text("When adding or moving stock, only genuine locations defined in 'All Locations' appear in dropdowns.", 48, y - 49, 8.5, "F2");
  ctx.text("All dummy locations (e.g. WH-A-01, Shelf-B4, Bin-09) and instructional guide cards are purged.", 48, y - 60, 8.5, "F2");
  ctx.text("2. Dynamic Location Capacity & Shelf Allocation:", 48, y - 73, 9, "F1");
  ctx.text("Items are tied directly to active warehouse zones, aisles, and retail shelves.", 48, y - 84, 8.5, "F2");
  ctx.text("Prevents assignment to non-existent warehouse locations and avoids stock fragmentation.", 48, y - 95, 8.5, "F2");
  ctx.text("3. Transfer & Audit Logging:", 48, y - 108, 9, "F1");
  ctx.text("Inter-branch and inter-location stock movements require explicit destination selection.", 48, y - 119, 8.5, "F2");

  y = 380;
  drawSectionCard(ctx, 36, y, 523, 140, "C. Reorder Thresholds & Real-Time Low Stock Intelligence");
  ctx.text("1. Reorder Level Safeguards:", 48, y - 38, 9, "F1");
  ctx.text("Each SKU maintains a minimum stock threshold (minStock).", 48, y - 49, 8.5, "F2");
  ctx.text("When on-hand quantity falls below this threshold, automated alerts are raised.", 48, y - 60, 8.5, "F2");
  ctx.text("2. Stock Status Donut Visualization:", 48, y - 73, 9, "F1");
  ctx.text("Dashboard dynamically groups catalog items into: In Stock, Low Stock, and Out of Stock.", 48, y - 84, 8.5, "F2");
  ctx.text("Computed live from current stock counts without artificial mock estimates.", 48, y - 95, 8.5, "F2");
  ctx.text("3. Fast Vendor Purchase Order Conversion:", 48, y - 108, 9, "F1");
  ctx.text("Low stock alerts offer 1-click generation of vendor purchase orders and vendor bills.", 48, y - 119, 8.5, "F2");

  drawFooter(ctx, 2, 4);
});

// ─────────────────────────────────────────────────────────────
// PAGE 3: BILLING, INVOICE PDF & WHATSAPP SHARING
// ─────────────────────────────────────────────────────────────
builder.addPage(ctx => {
  drawHeader(ctx, 3, 4, "3. BILLING ENGINE & HIGH-FIDELITY DISPATCH", "Tax Invoicing, Payment Modes & Statuses, WhatsApp PDF Generation & Zero-Link Sharing");

  let y = 700;
  drawSectionCard(ctx, 36, y, 523, 140, "A. GST-Compliant Tax Invoicing Engine");
  ctx.text("1. Standard A4 Formatting & Exact Alignment:", 48, y - 38, 9, "F1");
  ctx.text("Invoices are styled in Royal Blue & Ice Blue corporate layout, strictly constrained to 794px width.", 48, y - 49, 8.5, "F2");
  ctx.text("Client-side generator uses (0,0) viewport positioning to eliminate canvas offset clipping.", 48, y - 60, 8.5, "F2");
  ctx.text("2. Prominent Payment Mode & Payment Status:", 48, y - 73, 9, "F1");
  ctx.text("Every invoice explicitly prints Payment Mode (Cash, UPI, Bank Transfer, Card) in the metadata.", 48, y - 84, 8.5, "F2");
  ctx.text("Payment Status (PAID, PARTIAL, PENDING, OVERDUE) is highlighted with dedicated visual badges.", 48, y - 95, 8.5, "F2");
  ctx.text("3. Standard Indian Date Formatting (DD/MM/YYYY):", 48, y - 108, 9, "F1");
  ctx.text("Dates across all bills, estimates, vouchers, and statements are formatted as DD/MM/YYYY.", 48, y - 119, 8.5, "F2");
  ctx.text("Eliminates confusion between US MM/DD and Indian standard date formats.", 48, y - 130, 8.5, "F2");

  y = 540;
  drawSectionCard(ctx, 36, y, 523, 140, "B. WhatsApp PDF Sharing Protocol (No Payment Links, No Text Flooding)");
  ctx.text("1. Pure PDF Document Sharing:", 48, y - 38, 9, "F1");
  ctx.text("When sharing invoices via WhatsApp, the platform prepares the official PDF file directly.", 48, y - 49, 8.5, "F2");
  ctx.text("Long walls of text, bank wire details, and unrequested instructions are excluded from the message.", 48, y - 60, 8.5, "F2");
  ctx.text("2. Strict Omission of Online Payment Links:", 48, y - 73, 9, "F1");
  ctx.text("No mock or online payment links (pay.stashbook.io, Razorpay, Cashfree) are appended.", 48, y - 84, 8.5, "F2");
  ctx.text("Complies with user requirement for direct document-first invoice delivery.", 48, y - 95, 8.5, "F2");
  ctx.text("3. Clean WhatsApp Dispatch Summary:", 48, y - 108, 9, "F1");
  ctx.text("Message includes only Invoice Number, Business Name, Customer, Total Amount, Mode, and Status.", 48, y - 119, 8.5, "F2");
  ctx.text("Web Share API directly attaches the PDF file; fallback downloads the PDF for instant attachment.", 48, y - 130, 8.5, "F2");

  y = 380;
  drawSectionCard(ctx, 36, y, 523, 140, "C. Multi-Channel Communication Audit Trail");
  ctx.text("1. Automatic Delivery Logging:", 48, y - 38, 9, "F1");
  ctx.text("Every share via WhatsApp or Email records an immutable audit entry in communication_logs.", 48, y - 49, 8.5, "F2");
  ctx.text("Logs timestamp, recipient number/email, document reference, and dispatch outcome.", 48, y - 60, 8.5, "F2");
  ctx.text("2. Dual Email Support (SMTP & Resend):", 48, y - 73, 9, "F1");
  ctx.text("Supports corporate Gmail/GSuite SMTP as well as modern Resend transactional API.", 48, y - 84, 8.5, "F2");
  ctx.text("Invoices sent by email automatically attach the high-resolution vector PDF document.", 48, y - 95, 8.5, "F2");
  ctx.text("3. Quotation-to-Invoice Conversion:", 48, y - 108, 9, "F1");
  ctx.text("Accepted quotations convert to tax invoices in 1 click, retaining client details and line-item prices.", 48, y - 119, 8.5, "F2");

  drawFooter(ctx, 3, 4);
});

// ─────────────────────────────────────────────────────────────
// PAGE 4: DASHBOARD METRICS, FINANCIAL INTELLIGENCE & AUDIT
// ─────────────────────────────────────────────────────────────
builder.addPage(ctx => {
  drawHeader(ctx, 4, 4, "4. FINANCIAL INTELLIGENCE & OPERATIONAL CHECKLIST", "Dashboard Metrics, Real-Time Profit Calculation, Ledger Settlement & Verification");

  let y = 700;
  drawSectionCard(ctx, 36, y, 523, 145, "A. 4 Core Financial KPI Metrics (Today & Monthly)");
  ctx.text("1. Today's Sales:", 48, y - 38, 9, "F1");
  ctx.text("Gross revenue of all non-draft invoices generated on the current local calendar day.", 48, y - 49, 8.5, "F2");
  ctx.text("Includes real-time percentage trend comparison against yesterday's gross sales.", 48, y - 60, 8.5, "F2");
  ctx.text("2. Today's Profit (True Net Profit):", 48, y - 73, 9, "F1");
  ctx.text("Calculated as: Today's Net Sales - Item COGS (Purchase Cost) - Today's Operating Expenses.", 48, y - 84, 8.5, "F2");
  ctx.text("Provides immediate visibility into day-to-day business profitability.", 48, y - 95, 8.5, "F2");
  ctx.text("3. Monthly Sales:", 48, y - 108, 9, "F1");
  ctx.text("Total gross invoiced revenue for the ongoing calendar month (YYYY-MM).", 48, y - 119, 8.5, "F2");
  ctx.text("Includes total count of active commercial transactions completed this month.", 48, y - 130, 8.5, "F2");

  y = 535;
  drawSectionCard(ctx, 36, y, 523, 145, "B. Monthly Profit & Double-Entry Ledger Principles");
  ctx.text("1. Monthly Profit (Net Commercial Gain):", 48, y - 38, 9, "F1");
  ctx.text("Calculated as: Month Net Sales - Cumulative Line-Item COGS - Month Total Expenses.", 48, y - 49, 8.5, "F2");
  ctx.text("Displays actual net profit margin percentage (%) directly on the dashboard card.", 48, y - 60, 8.5, "F2");
  ctx.text("2. Payment Recording & Settlement:", 48, y - 73, 9, "F1");
  ctx.text("Customer payments automatically decrement outstanding balances and update invoice statuses.", 48, y - 84, 8.5, "F2");
  ctx.text("Supports partial settlements, split payments, and unified ledger statement generation.", 48, y - 95, 8.5, "F2");
  ctx.text("3. Clean Glassmorphism Dashboard Layout:", 48, y - 108, 9, "F1");
  ctx.text("Neat 4-card KPI grid replaces previous clutter, focusing on the core financial health of the shop.", 48, y - 119, 8.5, "F2");

  y = 370;
  drawSectionCard(ctx, 36, y, 523, 135, "C. System Operational Verification Checklist");
  ctx.text("[x] Multi-Tenant Data Isolation: Strictly scoped by business_id; zero cross-tenant visibility.", 48, y - 38, 8, "F1", 0.05, 0.45, 0.25);
  ctx.text("[x] Administrator Approval System: Central security authorization for user registration & password resets.", 48, y - 50, 8, "F1", 0.05, 0.45, 0.25);
  ctx.text("[x] Accurate Timestamps: IST (Asia/Kolkata) locale used in all administrative and audit emails.", 48, y - 62, 8, "F1", 0.05, 0.45, 0.25);
  ctx.text("[x] Stock Locations: Only genuine database locations displayed; dummy guides removed.", 48, y - 74, 8, "F1", 0.05, 0.45, 0.25);
  ctx.text("[x] Invoice WhatsApp Share: Aligned PDF layout, zero payment links, payment mode and status included.", 48, y - 86, 8, "F1", 0.05, 0.45, 0.25);
  ctx.text("[x] Clean Dashboard KPIs: Today Sales, Today Profit, Monthly Sales, Monthly Profit properly bound.", 48, y - 98, 8, "F1", 0.05, 0.45, 0.25);
  ctx.text("[x] Date Uniformity: Standard DD/MM/YYYY formatting rendered across all bills and documents.", 48, y - 110, 8, "F1", 0.05, 0.45, 0.25);

  drawFooter(ctx, 4, 4);
});

// Output PDF to public/ directory
const outDir = path.join(__dirname, '..', 'public');
if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });
const targetPdfPath = path.join(outDir, 'StashBook_Complete_Workflow_Manual.pdf');
const pdfBytes = builder.build();
fs.writeFileSync(targetPdfPath, pdfBytes);
console.log(`Successfully generated Workflow Manual PDF: ${targetPdfPath} (${pdfBytes.length} bytes)`);
