/**
	* API for the React page. Mounted at /api.
	* @file /routes/api.js
	*/
'use strict';

const express = require('express');
const router = express.Router();
const { logError } = require('./middleware.js');
const plaid = require('../services/plaid.js');
const { addBalances, flipAmounts } = require('../services/transactions.js');
const Bank = require('../models/bank.js');
const Column = require('../models/column.js');

/**
 * Check a date from the URL
 * @param {string} date - Date to check
 * @returns {boolean} True if it's a real date as YYYY-MM-DD
 */
function isDate(date) {
	return /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(Date.parse(date));
}

/**
 * Load one bank's transactions. Never throws, so one bank can't break the rest.
 * @param {Object} bank - Bank from the database
 * @param {string} start - First date to include, as YYYY-MM-DD
 * @param {Set<string>} hidden - Account IDs of cards removed from view
 * @returns {Promise<Object>} The bank's id, name, cards, transactions, pending, needsLogin and error
 */
async function loadBank({ id, name, access_token }, start, hidden) {
	const bank = {
		id, name, cards: [], transactions: [], pending: false, needsLogin: false, error: null,
	};

	try {
		const { transactions, accounts } = await plaid.getTransactions(access_token, start);
		bank.cards = accounts.map(acc => ({
			id: acc.account_id, name: acc.name, mask: acc.mask, hidden: hidden.has(acc.account_id),
		}));
		// balances are worked out from Plaid's signs, so flip them last
		bank.transactions = flipAmounts(addBalances(transactions, accounts))
			.filter(t => !hidden.has(t.account_id));
	} catch (err) {
		const plaidError = plaid.errorOf(err);

		// Plaid needs a moment to fetch transactions after a bank is linked
		if (plaidError?.error_code === 'PRODUCT_NOT_READY') {
			bank.pending = true;
		} else if (plaidError?.error_code === 'ITEM_LOGIN_REQUIRED') {
			bank.needsLogin = true;
		} else {
			logError(err, `loading bank ${id}`);
			bank.error = plaidError?.error_message || 'Could not load transactions';
		}
	}

	return bank;
}

// look up the bank for every route with an :id
router.param('id', async (req, res, next, id) => {
	req.bank = await Bank.findById(id);
	if (!req.bank) return res.status(404).json({ error: 'Bank not found' });
	next();
});

// every linked bank with its transactions since ?start. There is no end date,
// because balances are worked out backwards from today.
router.get('/banks', async (req, res) => {
	const { start } = req.query;
	if (!isDate(start)) return res.status(400).json({ error: 'Invalid start date' });

	const banks = await Bank.findAll();
	const hidden = await Bank.findHiddenCards();
	res.json(await Promise.all(banks.map(bank => loadBank(bank, start, hidden))));
});

// create a token to open Plaid Link with
router.post('/link_token', async (req, res) => {
	res.json({ link_token: await plaid.createLinkToken() });
});

// create a token to log in again to a bank that's already linked. Its access
// token stays the same, so there is nothing to save afterwards.
router.post('/banks/:id/link_token', async (req, res) => {
	res.json({ link_token: await plaid.createLinkToken(req.bank.access_token) });
});

// save the bank that was just linked in Plaid Link
router.post('/banks', async (req, res) => {
	const { public_token, allowDuplicate } = req.body || {};
	const name = req.body?.name || 'Bank';
	if (!public_token) {
		return res.status(400).json({ error: 'Missing public token' });
	}

	// ask before the exchange, because Plaid limits how many access tokens we get
	if (allowDuplicate !== true && await Bank.isLinked(name)) {
		return res.status(409).json({ error: `${name} is already linked` });
	}

	const { accessToken, itemId } = await plaid.exchangePublicToken(public_token);
	await Bank.create(name, accessToken, itemId);
	res.status(201).json({ success: true });
});

// remove a bank. Plaid goes first: if that fails we still have the token to retry.
router.delete('/banks/:id', async (req, res) => {
	await plaid.removeBank(req.bank.access_token);
	await Bank.remove(req.bank.id);
	res.json({ success: true });
});

// remove one card from view, or add it back
router.put('/banks/:id/cards/:cardId', async (req, res) => {
	const { hidden } = req.body || {};
	if (typeof hidden !== 'boolean') return res.status(400).json({ error: 'Invalid card setting' });

	await Bank.setCardHidden(req.bank.id,req.params.cardId, hidden);
	res.json({ success: true });
});

// the table's columns, in the order they're shown
router.get('/columns', async (req, res) => {
	res.json(await Column.findAll());
});

// save a new column order
router.put('/columns', async (req, res) => {
	const names = req.body;
	const current = (await Column.findAll()).map(column => column.name);

	// must be the same columns, each exactly once
	const valid = Array.isArray(names)
		&& names.length === current.length
		&& current.every(name => names.includes(name));
	if (!valid) return res.status(400).json({ error: 'Invalid column order' });

	await Column.saveOrder(names);
	res.json({ success: true });
});

module.exports = router;

// vim: set ts=2 sw=2 sts=2 noet filetype=javascript:
