const { app, ready } = require('../server');

module.exports = async (req, res) => {
  try {
    await ready;
  } catch (error) {
    console.error('[vercel] Initialization failed:', error && error.message ? error.message : error);
    res.status(503).json({ error: 'The data service is unavailable. Check database environment variables.' });
    return;
  }
  return app(req, res);
};
