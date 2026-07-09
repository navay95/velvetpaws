// src/middleware/errorHandler.js
const fs = require('fs');
const path = require('path');

function errorHandler(err, req, res, next) {
  // Log error
  const logLine = `[${new Date().toISOString()}] ${req.method} ${req.path} — ${err.message}\n${err.stack}\n\n`;
  const logPath = path.join(__dirname, '../../logs/errors.log');
  try { fs.appendFileSync(logPath, logLine); } catch (_) {}

  if (process.env.NODE_ENV === 'development') console.error(err);

  // Validation errors from express-validator
  if (err.type === 'validation') {
    return res.status(422).json({ error: 'Validation failed', details: err.errors });
  }
  // JWT errors
  if (err.name === 'JsonWebTokenError') return res.status(401).json({ error: 'Invalid token' });
  if (err.name === 'TokenExpiredError') return res.status(401).json({ error: 'Token expired' });
  // SQLite constraint errors
  if (err.code === 'SQLITE_CONSTRAINT_UNIQUE') {
    return res.status(409).json({ error: 'Already exists' });
  }
  // Default
  const status = err.status || err.statusCode || 500;
  res.status(status).json({
    error: status === 500 ? 'Something went wrong. Please try again.' : err.message,
    ...(process.env.NODE_ENV === 'development' && { stack: err.stack }),
  });
}

module.exports = { errorHandler };
