/**
 * Vercel Serverless Function: Catch-all handler for /api/*
 * Forwards requests to StashBook Backend Router (PostgreSQL / Business Logic)
 */

const { handleApiRoute } = require('../backend/routes/api');

module.exports = async (req, res) => {
  try {
    const isHandled = await handleApiRoute(req, res);
    if (!isHandled && !res.writableEnded) {
      const origin = (req.headers && req.headers.origin) ? req.headers.origin : '*';
      res.writeHead(404, {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': origin
      });
      res.end(JSON.stringify({ success: false, error: `API route not found: ${req.method} ${req.url}` }));
    }
  } catch (err) {
    console.error('Unhandled Vercel API error:', err);
    if (!res.writableEnded) {
      const origin = (req.headers && req.headers.origin) ? req.headers.origin : '*';
      res.writeHead(500, {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': origin
      });
      res.end(JSON.stringify({ success: false, error: err.message || 'Internal server error' }));
    }
  }
};
