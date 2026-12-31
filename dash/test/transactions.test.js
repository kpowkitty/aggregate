/**
	* Tests for running balances and calls to Plaid.
	* @file /test/transactions.test.js
	*/
'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { PlaidApi } = require('plaid');
const { fakeAccounts, fakeTransactions, plaidError } = require('./helpers.js');
const { addBalances } = require('../services/transactions.js');
const plaid = require('../services/plaid.js');

// Get one transaction's balances as [before, after]
function balancesOf(name, trans, accounts = fakeAccounts()) {
	const t = addBalances(trans, accounts).find(t => t.name === name);
	return [t.account_balance_before, t.account_balance_after];
}

test('checking balances walk back from the current balance', () => {
	assert.deepEqual(balancesOf('Uber', fakeTransactions()), [120, 100]);
	assert.deepEqual(balancesOf('Payroll', fakeTransactions()), [-380, 120]);
});

test('credit purchases raise the balance owed and payments lower it', () => {
	assert.deepEqual(balancesOf('SparkFun', fakeTransactions()), [320, 410]);
	assert.deepEqual(balancesOf('Card Payment', fakeTransactions()), [345, 320]);
});

test('pending transactions get a mask but no balance', () => {
	assert.deepEqual(balancesOf('Cafe', fakeTransactions()), [undefined, undefined]);
	const trans = addBalances(fakeTransactions(), fakeAccounts());
	assert.equal(trans.find(t => t.name === 'Cafe').account_mask, '0000');
});

test('transactions from unknown accounts are left alone', () => {
	assert.deepEqual(balancesOf('Uber', fakeTransactions(), []), [undefined, undefined]);
});

test('removing a bank Plaid already removed is not an error', async (t) => {
	let code = 'ITEM_NOT_FOUND';
	t.mock.method(PlaidApi.prototype, 'itemRemove', async () => { throw plaidError(code, 'failed'); });

	await plaid.removeBank('token');
	code = 'INTERNAL_SERVER_ERROR';
	await assert.rejects(plaid.removeBank('token'));
});

test('every page of transactions is fetched', async (t) => {
	const all = Array.from({ length: 1201 }, (_, i) => ({ transaction_id: i }));
	const get = t.mock.method(PlaidApi.prototype, 'transactionsGet', async ({ options }) => ({
		data: {
			transactions: all.slice(options.offset, options.offset + options.count),
			total_transactions: all.length,
			accounts: fakeAccounts(),
		},
	}));

	const { transactions, accounts } = await plaid.getTransactions('token', '2026-01-01');
	assert.deepEqual(transactions, all);
	assert.equal(get.mock.calls[0].arguments[0].start_date, '2026-01-01');
	assert.equal(accounts.length, 2);
	assert.equal(get.mock.callCount(), 3);
});

// vim: set ts=2 sw=2 sts=2 noet filetype=javascript:
