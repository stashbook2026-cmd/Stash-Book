/**
 * Vercel Serverless Function: POST /api/vendor-bills/ai-scan
 * High-accuracy server-side vendor bill extraction using Google Gemini Vision AI.
 * Runs on Vercel Node.js runtime with ZERO external npm dependencies.
 */

const DEFAULT_GEMINI_KEY = '';

module.exports = async (req, res) => {
  // CORS Headers
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS,PATCH,DELETE,POST,PUT');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version, x-business-id, authorization'
  );

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }

  try {
    const body = req.body || {};
    let imageBase64 = body.image || '';
    const isPdf = !!body.isPdf;
    const apiKey = (body.apiKey && body.apiKey.length > 10 && body.apiKey !== 'undefined')
      ? body.apiKey
      : (process.env.GEMINI_API_KEY || DEFAULT_GEMINI_KEY);

    if (!apiKey) {
      return res.status(400).json({ success: false, error: 'GEMINI_API_KEY is not configured' });
    }

    if (!imageBase64) {
      return res.status(400).json({ success: false, error: 'No image data provided' });
    }

    let mimeType = isPdf ? 'application/pdf' : 'image/jpeg';
    if (imageBase64.startsWith('data:')) {
      const commaIdx = imageBase64.indexOf(',');
      const meta = imageBase64.substring(0, commaIdx);
      const match = meta.match(/^data:([^;]+);base64/);
      if (match) mimeType = match[1];
      imageBase64 = imageBase64.substring(commaIdx + 1);
    } else {
      imageBase64 = imageBase64.replace(/^data:[^;]+;base64,/, '');
    }

    const prompt = `You are an expert accounting document, GST invoice, and purchase challan parser.
Inspect this vendor purchase bill / challan / GST invoice image carefully and extract all details.
It can be machine-printed or handwritten paper bill with pen strokes on ruled/unruled paper.
Extract supplier/vendor name (e.g. from shop header or 'Supplier:' line), challan/bill number (e.g. 'No: 1765'), date (convert to YYYY-MM-DD), line items with description, quantity, unit rate, and amount, and grand total.
CRITICAL: The vendor name is ONLY the supplier/shop name. NEVER extract document titles like 'PURCHASE CHALLAN', 'CHALLAN', 'TAX INVOICE', 'INVOICE', 'CASH MEMO', 'ESTIMATE' as vendor name. If no distinct supplier name exists, set vendor.name to "".
Return ONLY a valid JSON object (no markdown, no backticks, no markdown code blocks) with this exact schema:
{
  "vendor": { "name": "...", "gstin": "...", "phone": "...", "address": "..." },
  "invoice": { "invoice_number": "...", "invoice_date": "YYYY-MM-DD", "due_date": "YYYY-MM-DD" },
  "items": [
    { "description": "...", "hsn_sac": "...", "quantity": 1, "unit": "unit", "rate": 0, "discount": 0, "taxable_amount": 0, "gst_percent": 0, "cgst": 0, "sgst": 0, "igst": 0, "amount": 0 }
  ],
  "summary": { "subtotal": 0, "discount": 0, "cgst": 0, "sgst": 0, "igst": 0, "round_off": 0, "grand_total": 0 },
  "payment": { "payment_status": "unpaid", "payment_method": null },
  "confidence": 0.95
}`;

    const models = ['gemini-flash-lite-latest', 'gemini-flash-latest', 'gemini-3.8-flash', 'gemini-3.5-flash-lite'];
    let lastError = null;

    for (const model of models) {
      let controller = null;
      let timeoutId = null;
      try {
        controller = new AbortController();
        timeoutId = setTimeout(() => controller.abort(), 15000);

        const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
        const aiRes = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{
              parts: [
                { text: prompt },
                { inlineData: { mimeType: mimeType, data: imageBase64 } }
              ]
            }],
            generationConfig: {
              temperature: 0.1,
              responseMimeType: 'application/json'
            }
          }),
          signal: controller.signal
        });
        clearTimeout(timeoutId);

        if (aiRes.ok) {
          const aiJson = await aiRes.json();
          const parts = aiJson.candidates?.[0]?.content?.parts || [];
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
          if (text) {
            let parsed = null;
            try {
              parsed = JSON.parse(text.trim());
            } catch (_) {
              const match = text.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
              if (match && match[1]) {
                try { parsed = JSON.parse(match[1].trim()); } catch (_) {}
              }
              if (!parsed) {
                const firstBrace = text.indexOf('{');
                const lastBrace = text.lastIndexOf('}');
                if (firstBrace !== -1 && lastBrace > firstBrace) {
                  try { parsed = JSON.parse(text.slice(firstBrace, lastBrace + 1)); } catch (_) {}
                }
              }
            }

            if (parsed && (parsed.vendor || parsed.items || parsed.summary)) {
              return res.status(200).json({ success: true, extractedData: parsed });
            }
          }
        } else {
          const errText = await aiRes.text();
          lastError = new Error(`Gemini ${model} HTTP ${aiRes.status}: ${errText}`);
        }
      } catch (innerErr) {
        lastError = innerErr;
      }
    }

    return res.status(500).json({
      success: false,
      error: 'EXTRACTION_FAILED',
      message: lastError ? lastError.message : 'All AI models failed'
    });
  } catch (err) {
    return res.status(500).json({
      success: false,
      error: 'INTERNAL_ERROR',
      message: err.message
    });
  }
};
