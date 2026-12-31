/**
	* Express.js middleware for Aggregate controller.
	* @file /routes/middleware.js
	*/
'use strict';

const plaid = require('../services/plaid.js');

const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]'];

/**
 * Only answer requests addressed to this computer. There is no login, so this
 * stops other websites from reaching the API through a domain of their own.
 */
function requireLocalHost(req, res, next) {
	if (LOCAL_HOSTS.includes(req.hostname)) return next();
	res.status(403).json({ error: 'Aggregate only runs on this computer' });
}

/**
 * Log an error
 * @param {Error} err - Error to log
 * @param {string} where - What was happening
 */
function logError(err, where) {
	// never log the whole error: Plaid's carry our secret in the headers
	console.error(`Error ${where}: ${err.message}`, err.stack);
}

/**
 * Central error handling middleware
 */
function errorHandler(err, req, res, next) {
	logError(err, `at ${req.originalUrl}`);
	const status = err.response?.status || err.status || 500;

	// don't show internal details, such as SQL errors, to the user
	const message = plaid.errorOf(err)?.error_message
		|| (status < 500 ? err.message : 'An unexpected error occurred');
	res.status(status).json({ error: message });
}

module.exports = { requireLocalHost, logError, errorHandler };

// vim: set ts=2 sw=2 sts=2 noet filetype=javascript:
