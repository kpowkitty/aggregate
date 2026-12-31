/**
	* Shared test setup: test database and fake Plaid.
	* @file /test/helpers.js
	*/
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { mock } = require('node:test');

// Never use the real key. Must be set before config.js reads .env.
process.env.TOKEN_KEY = 'ab'.repeat(32);
const config = require('../config.js');

// Tests delete all banks, so never let them near the real database
assert.match(config.db.database, /_test$/, 'Run the tests with: npm test');

const db = require('../db.js');
const plaid = require('../services/plaid.js');
const app = require('../app.js');

/**
 * Accounts as Plaid returns them
 * @returns {Object[]} A checking and a credit account
 */
function fakeAccounts() {
	return [
		{ account_id: 'chk', name: 'Checking', mask: '0000', type: 'depository', balances: { current: 100 } },
		{ account_id: 'cc', name: 'Credit Card', mask: '3333', type: 'credit', balances: { current: 410 } },
	];
}

/**
 * Get a recent date, as Plaid writes them
 * @param {number} days - How many days ago
 * @returns {string} Date as YYYY-MM-DD, in the local time zone
 */
function daysAgo(days) {
	const date = new Date();
	date.setDate(date.getDate() - days);
	return date.toLocaleDateString('sv');	// Sweden writes dates as YYYY-MM-DD
}

/**
 * Transactions as Plaid returns them, in no particular order
 * @returns {Object[]} Transactions for both fake accounts
 */
function fakeTransactions() {
	return [
		{ transaction_id: 't1', account_id: 'chk', date: daysAgo(4), amount: -500, name: 'Payroll', pending: false },
		{ transaction_id: 't2', account_id: 'chk', date: daysAgo(2), amount: 20, name: 'Uber', pending: false },
		{ transaction_id: 't3', account_id: 'chk', date: daysAgo(1), amount: 7, name: 'Cafe', pending: true },
		{ transaction_id: 't4', account_id: 'cc', date: daysAgo(5), amount: -25, name: 'Card Payment', pending: false },
		{ transaction_id: 't5', account_id: 'cc', date: daysAgo(3), amount: 90, name: 'SparkFun', pending: false },
	];
}

/**
 * Make an error like the ones Plaid's library throws
 * @param {string} code - Plaid error code
 * @param {string} message - Plaid error message
 * @returns {Error} The error
 */
function plaidError(code, message) {
	const response = { status: 400, data: { error_code: code, error_message: message } };
	return Object.assign(new Error('Request failed'), { response });
}

/**
 * Run schema.sql on the test database
 * @returns {Promise<void>}
 */
async function applySchema() {
	const schema = fs.readFileSync(path.join(__dirname, '../schema.sql'), 'utf8');
	for (const statement of schema.split(';').filter(s => s.trim())) {
		await db.query(statement);
	}
}

/**
 * Create the tables, fake Plaid and start the app on a free port
 * @returns {Promise<string>} Base URL of the app
 */
async function startApp() {
	await applySchema();

	// each public token becomes its own bank
	mock.method(plaid, 'createLinkToken', async () => 'link');
	mock.method(plaid, 'removeBank', async () => {});
	mock.method(plaid, 'exchangePublicToken', async token => (
		{ accessToken: `SECRET-${token}`, itemId: `item-${token}` }
	));
	mock.method(plaid, 'getTransactions', async token => ({
		// transaction IDs are unique across banks, as Plaid's are
		transactions: fakeTransactions().map(t => (
			{ ...t, transaction_id: `${t.transaction_id}-${token.replace('SECRET-', '')}` }
		)),
		accounts: fakeAccounts(),
	}));

	// the app logs expected errors, which would clutter the results
	mock.method(console, 'error', () => {});

	const server = await new Promise(resolve => {
		const s = app.listen(0, 'localhost', () => resolve(s));
	});
	return `http://localhost:${server.address().port}`;
}

/**
 * Go back to a new database: no banks, and the starting column order
 * @returns {Promise<void>}
 */
async function resetDb() {
	await db.query('DELETE FROM banks');
	await db.query('DELETE FROM table_columns');
	await applySchema();
}

module.exports = {
	startApp, applySchema, resetDb, daysAgo, fakeAccounts, fakeTransactions, plaidError,
};

// vim: set ts=2 sw=2 sts=2 noet filetype=javascript:
