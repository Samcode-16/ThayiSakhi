let cached;

module.exports = async (req, res) => {
  try {
    if (!cached) cached = require('../server');
    await cached.ready;
    return cached.app(req, res);
  } catch (error) {
    console.error('[vercel] Initialization failed:', error && error.message ? error.message : error);
    res.status(503).json({
      error: 'The data service is unavailable. Check database environment variables in Vercel.'
    });
  }
};
