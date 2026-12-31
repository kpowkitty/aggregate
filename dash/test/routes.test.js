/**
	* Tests for the API, using real requests.
	* @file /test/routes.test.js
	*/
'use strict';

const assert = require('node:assert/strict');
const http = require('node:http');
const { test, before, beforeEach } = require('node:test');
const { startApp, applySchema, resetDb, plaidError } = require('./helpers.js');
const db = require('../db.js');
const Bank = require('../models/bank.js');
const { encrypt, decrypt } = require('../services/secrets.js');
const plaid = require('../services/plaid.js');

let base;

before(async () => { base = await startApp(); });
beforeEach(resetDb);

// Send JSON and get back the status and text
async function send(method, url, body) {
	const res = await fetch(base + url, {
		method,
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(body),
	});
	return { status: res.status, text: await res.text() };
}

const addBank = (token, name) => send('POST', '/api/banks', { public_token: token, name });
const getBanks = async () => (await fetch(`${base}/api/banks?start=2026-01-01`)).json();
const saveOrder = names => send('PUT', '/api/columns', names);
const getOrder = async () => (
	(await (await fetch(`${base}/api/columns`)).json()).map(column => column.name)
);

test('there are no banks to start with', async () => {
	assert.deepEqual(await getBanks(), []);
});

test('several banks can be linked, each with its transactions', async () => {
	assert.equal((await addBank('a', 'Chase')).status, 201);
	assert.equal((await addBank('b', 'Ally')).status, 201);

	const banks = await getBanks();
	assert.deepEqual(banks.map(bank => bank.name), ['Chase', 'Ally']);
	assert.deepEqual(banks.map(bank => bank.transactions.length), [5, 5]);
	assert.ok(!JSON.stringify(banks).includes('SECRET'), 'leaks an access token');
});

test('linking a bank again needs confirmation, before Plaid is asked', async () => {
	await addBank('a', 'Chase');
	const exchanges = plaid.exchangePublicToken.mock.callCount();

	const refused = await addBank('b', 'Chase');
	assert.equal(refused.status, 409);
	assert.match(refused.text, /Chase is already linked/);
	assert.equal(plaid.exchangePublicToken.mock.callCount(), exchanges);
	assert.equal((await getBanks()).length, 1);

	const again = { public_token: 'b', name: 'Chase', allowDuplicate: true };
	assert.equal((await send('POST', '/api/banks', again)).status, 201);
	assert.equal((await getBanks()).length, 2);
});

test('access tokens are encrypted in the database', async () => {
	await addBank('a', 'Chase');
	await addBank('b', 'Ally');

	const [rows] = await db.query('SELECT * FROM banks');
	const stored = JSON.stringify(rows) + rows.map(row => Buffer.from(row.access_token, 'base64'));
	assert.ok(!stored.includes('SECRET'));
	assert.deepEqual((await Bank.findAll()).map(bank => bank.access_token), ['SECRET-a', 'SECRET-b']);
});

test('encryption never repeats itself and notices changes', () => {
	const stored = encrypt('SECRET');
	assert.notEqual(stored, encrypt('SECRET'));
	assert.equal(decrypt(stored), 'SECRET');

	const bytes = Buffer.from(stored, 'base64');
	bytes[bytes.length - 1] ^= 1;
	assert.throws(() => decrypt(bytes.toString('base64')));
});

test('one failing bank does not hide the others', async (t) => {
	await addBank('a', 'Chase');
	await addBank('b', 'Ally');
	await addBank('c', 'Citi');
	const working = plaid.getTransactions;
	t.mock.method(plaid, 'getTransactions', async token => {
		if (token === 'SECRET-a') throw plaidError('INSTITUTION_DOWN', 'bank is down');
		if (token === 'SECRET-b') throw plaidError('PRODUCT_NOT_READY', 'not ready');
		return working(token);
	});

	const [chase, ally, citi] = await getBanks();
	assert.equal(chase.error, 'bank is down');
	assert.deepEqual([ally.pending, ally.error], [true, null]);
	assert.equal(citi.transactions.length, 5);
});

test('reconnecting and removing need a bank that exists', async () => {
	assert.equal((await send('POST', '/api/banks/0/link_token')).status, 404);
	assert.equal((await send('DELETE', '/api/banks/0')).status, 404);
});

test('a removed card is left out until it is added back', async () => {
	await addBank('a', 'Chase');
	const [{ id }] = await getBanks();
	const names = async () => (await getBanks())[0].transactions.map(t => t.name).sort();
	const setHidden = hidden => send('PUT', `/api/banks/${id}/cards/cc`, { hidden });

	assert.equal((await setHidden(true)).status, 200);
	assert.equal((await setHidden(true)).status, 200);
	assert.deepEqual(await names(), ['Cafe', 'Payroll', 'Uber']);
	assert.deepEqual((await getBanks())[0].cards, [
		{ id: 'chk', name: 'Checking', mask: '0000', hidden: false },
		{ id: 'cc', name: 'Credit Card', mask: '3333', hidden: true },
	]);

	await setHidden(false);
	assert.equal((await names()).length, 5);

	assert.equal((await setHidden('yes')).status, 400);
	assert.equal((await send('PUT', '/api/banks/0/cards/cc', { hidden: true })).status, 404);
});

test('removing a bank forgets its removed cards', async () => {
	await addBank('a', 'Chase');
	const [{ id }] = await getBanks();
	await send('PUT', `/api/banks/${id}/cards/cc`, { hidden: true });
	assert.equal((await Bank.findHiddenCards()).size, 1);

	assert.equal((await send('DELETE', `/api/banks/${id}`)).status, 200);
	assert.equal((await Bank.findHiddenCards()).size, 0);
});

test('a bank is kept if Plaid could not cancel it', async (t) => {
	await addBank('a', 'Chase');
	const [{ id }] = await getBanks();
	const cancel = t.mock.method(plaid, 'removeBank', async () => { throw plaidError('X', 'try later'); });

	assert.equal((await send('DELETE', `/api/banks/${id}`)).status, 400);
	assert.equal(cancel.mock.calls[0].arguments[0], 'SECRET-a');
	assert.equal((await getBanks()).length, 1);
});

test('loading transactions needs a real start date', async () => {
	for (const query of ['', '?start=', '?start=yesterday', '?start=2026-13-01']) {
		assert.equal((await fetch(`${base}/api/banks${query}`)).status, 400, query);
	}
});

test('linking needs a public token', async () => {
	assert.equal((await send('POST', '/api/banks', {})).status, 400);
	assert.deepEqual(await getBanks(), []);
});

test('the column order is saved, and re-running the schema keeps it', async () => {
	const order = ['merchant', 'new_balance', 'card', 'date', 'old_balance', 'amount'];
	assert.equal((await saveOrder(order)).status, 200);
	assert.deepEqual(await getOrder(), order);

	await applySchema();
	assert.deepEqual(await getOrder(), order);
});

test('an invalid column order is refused', async () => {
	const start = await getOrder();
	const missing = start.slice(1);
	for (const order of [{}, [], missing, [...missing, 'nope'], [...missing, missing[0]], [...start, 'card']]) {
		assert.equal((await saveOrder(order)).status, 400, JSON.stringify(order));
	}
	assert.deepEqual(await getOrder(), start);
});

test('a bank that cannot be saved is an error without internal details', async (t) => {
	t.mock.method(Bank, 'create', async () => { throw new Error('secret db detail'); });

	const res = await addBank('a', 'Chase');
	assert.equal(res.status, 500);
	assert.ok(!res.text.includes('secret db detail'));
});

test('requests through another domain are refused', async () => {
	const status = await new Promise((resolve, reject) => {
		http.get(`${base}/api/banks`, { headers: { Host: 'evil.example' } }, res => {
			res.resume();
			resolve(res.statusCode);
		}).on('error', reject);
	});
	assert.equal(status, 403);
});

// vim: set ts=2 sw=2 sts=2 noet filetype=javascript:
