/**
 * Vercel Serverless Function: GET & POST /api/documents/csv
 * Generates and streams standard UTF-8 CSV attachments with BOM
 * for clean Excel / Sheets opening across Android OS, iOS, and desktop browsers.
 */

module.exports = async (req, res) => {
  // CORS Headers
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS,POST');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version, authorization'
  );

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  try {
    let csvText = '';
    let filename = 'Export';

    if (req.method === 'POST') {
      const body = req.body || {};
      filename = body.filename || 'Export';
      csvText = body.data || body.csv || '';
    } else {
      const q = req.query || {};
      filename = q.filename || 'Export';
      if (q.data) {
        try {
          csvText = Buffer.from(q.data, 'base64').toString('utf8');
        } catch (_) {
          csvText = decodeURIComponent(q.data);
        }
      }
    }

    const safeFilename = filename.replace(/[^a-zA-Z0-9_-]/g, '_');
    const fullFilename = `StashBook_${safeFilename}_${new Date().toISOString().split('T')[0]}.csv`;
    const bomBuffer = Buffer.from('\uFEFF' + csvText, 'utf8');

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${fullFilename}"`);
    res.setHeader('Content-Length', bomBuffer.length);
    res.setHeader('Cache-Control', 'no-cache');

    return res.status(200).send(bomBuffer);
  } catch (err) {
    console.error('CSV export error:', err);
    return res.status(500).json({ success: false, error: err.message || 'Failed to export CSV' });
  }
};
