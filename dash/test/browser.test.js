/**
	* Tests for the built React page, run in jsdom against the real server.
	* @file /test/browser.test.js
	*/
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test, before, beforeEach } = require('node:test');
const { setTimeout: sleep } = require('node:timers/promises');
const { JSDOM } = require('jsdom');
const { startApp, resetDb, daysAgo, plaidError } = require('./helpers.js');
const Bank = require('../models/bank.js');
const Column = require('../models/column.js');
const plaid = require('../services/plaid.js');

const NEWEST_FIRST = ['Cafe', 'Uber', 'SparkFun', 'Payroll', 'Card Payment'];
const MONEY_IN_FIRST = ['Payroll', 'Card Payment', 'Cafe', 'Uber', 'SparkFun'];

let base;

before(async () => { base = await startApp(); });
beforeEach(resetDb);

/**
 * Open the page and wait for it to load
 * @param {string} url - Path and query to open
 * @param {string} today - Date the page thinks it is, as YYYY-MM-DD; default is the real one
 * @returns {Promise<Object>} The page's window
 */
async function openPage(url = '/', today = null) {
	const html = await (await fetch(base + url)).text();
	const { window } = new JSDOM(html, { url: base + url, runScripts: 'outside-only' });
	if (today) {
		window.Date = class extends window.Date {
			constructor(...args) {
				super(...(args.length ? args : [`${today}T12:00:00`]));
			}
		};
	}
	window.fetch = (path, options) => fetch(base + path, options);

	// jsdom can't run module scripts, so run the built one directly
	const [, script] = html.match(/src="(\/assets\/[^"]+\.js)"/);
	window.eval(await (await fetch(base + script)).text());
	await until(() => window.document.querySelector('table')
		&& !window.document.body.textContent.includes('Loading...'));
	return window;
}

/**
 * Wait for something to become true
 * @param {Function} check - Returns true when done
 */
async function until(check) {
	for (let i = 0; i < 500; i++) {
		if (check()) return;
		await sleep(10);
	}
	assert.fail(`Timed out waiting for: ${check}`);
}

// Get the error shown on the page, if any
function errorOn(window) {
	return window.document.querySelector('.message-error')?.textContent;
}

// Click the first button with this text
function click(window, label) {
	[...window.document.querySelectorAll('button')].find(b => b.textContent === label).click();
}

// Get the text of one column, by its position from 0
function column(window, i) {
	return [...window.document.querySelectorAll('tbody tr')].map(row => row.cells[i]?.textContent);
}

// Choose an option in a menu, found by its label
function choose(window, label, value) {
	const select = [...window.document.querySelectorAll('label')]
		.find(l => l.textContent.startsWith(label))
		.querySelector('select');
	select.value = value;
	select.dispatchEvent(new window.Event('change', { bubbles: true }));
}

const chooseSort = (window, value) => choose(window, 'Sort:', value);
const chooseDates = (window, value) => choose(window, 'Dates:', value);

/**
 * Click a button that opens Plaid, with a fake popup
 * @param {Object} window - The page's window
 * @param {string} label - The button's text
 * @returns {Promise<Object>} The options the page gave Plaid
 */
async function openPlaid(window, label) {
	let options;
	let opened = false;
	window.Plaid = { create: o => { options = o; return { open: () => { opened = true; } }; } };
	click(window, label);
	await until(() => opened);
	return options;
}

const clickAddBank = window => openPlaid(window, 'Add bank');

test('it opens on an empty table, with buttons to add a bank and open the menu', async () => {
	const { document } = await openPage();
	assert.match(document.querySelector('tbody').textContent, /No transactions yet/);
	const buttons = [...document.querySelectorAll('button')];
	assert.deepEqual(buttons.map(b => b.textContent), ['Add bank', '☰']);

	// jsdom can't open popovers, so check the button is connected to the menu
	const menu = document.getElementById(buttons[1].getAttribute('popovertarget'));
	assert.equal(menu.getAttribute('popover'), 'auto');
	assert.match(menu.textContent, /No banks linked yet/);
});

test('adding a bank fills in the table', async () => {
	const window = await openPage();
	const { token, onSuccess } = await clickAddBank(window);
	assert.equal(token, 'link');

	await onSuccess('a', { institution: { name: 'Chase' } });
	await until(() => column(window, 3).length === 5);

	const [cafe, uber] = window.document.querySelectorAll('tbody tr');
	const text = row => [...row.cells].map(cell => cell.textContent);
	const day = date => new Date(date).toLocaleDateString(undefined, { timeZone: 'UTC' });
	assert.deepEqual(text(cafe), ['Chase 0000', day(daysAgo(1)), '-$7.00', 'Cafe', 'N/A', 'N/A']);
	assert.deepEqual(text(uber), ['Chase 0000', day(daysAgo(2)), '-$20.00', 'Uber', '$120.00', '$100.00']);
});

test('banks are still there after a refresh, sorted together', async () => {
	await Bank.create('Chase', 'SECRET-a', 'a');
	await Bank.create('Ally', 'SECRET-b', 'b');

	const window = await openPage();
	assert.deepEqual(column(window, 3), NEWEST_FIRST.flatMap(name => [name, name]));
	assert.deepEqual(column(window, 0).slice(0, 2), ['Chase 0000', 'Ally 0000']);
});

test('sorting works and survives a refresh', async () => {
	await Bank.create('Chase', 'SECRET-a', 'a');
	const window = await openPage();

	for (const [sort, names] of [
		['date-asc', [...NEWEST_FIRST].reverse()],
		['amount-desc', MONEY_IN_FIRST],
		['amount-asc', [...MONEY_IN_FIRST].reverse()],
		['date-desc', NEWEST_FIRST],
	]) {
		chooseSort(window, sort);
		await until(() => window.location.search === `?sort=${sort}`);
		await until(() => String(column(window, 3)) === String(names));

		const refreshed = await openPage(`/${window.location.search}`);
		assert.deepEqual(column(refreshed, 3), names, sort);
	}

	assert.deepEqual(column(await openPage('/?sort=nope'), 3), NEWEST_FIRST);
});

test('sorting by merchant groups each merchant, newest first', async (t) => {
	await Bank.create('Chase', 'SECRET-a', 'a');
	// larger amounts are newer, to tell a merchant's rows apart
	const trans = ['uber', 'Cafe', 'Uber', 'Cafe'].map((name, i) => (
		{ transaction_id: `t${i}`, date: daysAgo(9 - i), amount: i + 1, name }
	));
	t.mock.method(plaid, 'getTransactions', async () => ({ transactions: trans, accounts: [] }));

	const window = await openPage('/?sort=merchant-asc');
	assert.deepEqual(column(window, 3), ['Cafe', 'Cafe', 'Uber', 'uber']);
	assert.deepEqual(column(window, 2), ['-$4.00', '-$2.00', '-$3.00', '-$1.00']);

	chooseSort(window, 'merchant-desc');
	await until(() => column(window, 3)[0] === 'Uber');
	assert.deepEqual(column(window, 2), ['-$3.00', '-$1.00', '-$4.00', '-$2.00']);
});

test('sorting by card groups each card, newest first', async () => {
	await Bank.create('Chase', 'SECRET-a', 'a');
	await Bank.create('Ally', 'SECRET-b', 'b');
	const checking = ['Cafe', 'Uber', 'Payroll'];
	const credit = ['SparkFun', 'Card Payment'];
	const cards = (...names) => names.flatMap(name => (
		Array(name.endsWith('0000') ? 3 : 2).fill(name)
	));

	const window = await openPage('/?sort=card-asc');
	assert.deepEqual(column(window, 0), cards('Ally 0000', 'Ally 3333', 'Chase 0000', 'Chase 3333'));
	assert.deepEqual(column(window, 3), [...checking, ...credit, ...checking, ...credit]);

	chooseSort(window, 'card-desc');
	await until(() => column(window, 0)[0] === 'Chase 3333');
	assert.deepEqual(column(window, 0), cards('Chase 3333', 'Chase 0000', 'Ally 3333', 'Ally 0000'));
	assert.deepEqual(column(window, 3), [...credit, ...checking, ...credit, ...checking]);
});

// Get the table's headings, in order
function headings(window) {
	return [...window.document.querySelectorAll('th')].map(th => th.textContent);
}

// Drag one heading onto another, with the events a browser sends
async function drag(window, from, to) {
	for (const [type, label] of [['dragstart', from], ['dragover', to], ['drop', to], ['dragend', from]]) {
		const event = new window.Event(type, { bubbles: true, cancelable: true });
		event.dataTransfer = { setData() {} };
		[...window.document.querySelectorAll('th')]
			.find(th => th.textContent === label)
			.dispatchEvent(event);
		await sleep(10);
	}
}

test('columns can be dragged into a new order that is kept in the database', async () => {
	await Bank.create('Chase', 'SECRET-a', 'a');
	const window = await openPage();

	await drag(window, 'Merchant', 'Card');
	assert.deepEqual(headings(window), ['Merchant', 'Card', 'Date', 'Amount', 'Old Balance', 'New Balance']);
	assert.deepEqual(column(window, 0), NEWEST_FIRST);

	await drag(window, 'Card', 'Amount');
	const order = ['Merchant', 'Date', 'Amount', 'Card', 'Old Balance', 'New Balance'];
	assert.deepEqual(headings(window), order);
	assert.equal(window.document.querySelector('.dragging, .drop-target'), null);

	assert.deepEqual(headings(await openPage()), order);
});

test('a column order that cannot be saved is undone', async (t) => {
	t.mock.method(Column, 'saveOrder', async () => { throw new Error('db down'); });
	const window = await openPage();
	const before = headings(window);

	await drag(window, 'Merchant', 'Card');
	await until(() => errorOn(window));
	assert.equal(errorOn(window), 'Could not save the column order: An unexpected error occurred');
	assert.deepEqual(headings(window), before);
});

/**
 * Type into an input
 * @param {Object} window - The page's window
 * @param {Object} input - The input element
 * @param {string} value - What to type
 */
function type(window, input, value) {
	// React ignores a value set the usual way, thinking it already knows it
	const { set } = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value');
	set.call(input, value);
	input.dispatchEvent(new window.Event('input', { bubbles: true }));
}

const summaryOf = window => window.document.querySelector('.summary').textContent;
const totalRow = window => (
	[...window.document.querySelectorAll('tfoot td')].map(cell => cell.textContent)
);

test('searching shows one merchant with its total', async () => {
	await Bank.create('Chase', 'SECRET-a', 'a');
	await Bank.create('Ally', 'SECRET-b', 'b');
	const window = await openPage();
	const search = window.document.querySelector('[type=search]');
	assert.equal(summaryOf(window), '10 transactions');
	assert.deepEqual(totalRow(window), ['Total', '', '$816.00', '', '', '']);

	type(window, search, ' uBER');
	await until(() => column(window, 3).length === 2);
	assert.deepEqual(column(window, 3), ['Uber', 'Uber']);
	assert.equal(summaryOf(window), '2 transactions');
	assert.deepEqual(totalRow(window), ['Total', '', '-$40.00', '', '', '']);

	// the total stays under Amount when it's moved
	await drag(window, 'Amount', 'Card');
	assert.deepEqual(totalRow(window), ['-$40.00', 'Total', '', '', '', '']);

	type(window, search, 'nothing');
	await until(() => window.document.querySelector('.no-data'));
	assert.match(window.document.querySelector('.no-data').textContent, /No matching/);
	assert.deepEqual(totalRow(window), []);
});

test('searching for several merchants shows any of them', async (t) => {
	await Bank.create('Chase', 'SECRET-a', 'a');
	const trans = ['United Airlines', 'United Rentals', 'Uber', 'Cafe'].map((name, i) => (
		{ transaction_id: name, date: daysAgo(i + 1), amount: 1, name }
	));
	t.mock.method(plaid, 'getTransactions', async () => ({ transactions: trans, accounts: [] }));
	const window = await openPage();

	for (const [search, names] of [
		['united, uber', ['United Airlines', 'United Rentals', 'Uber']],
		['united airlines, uber', ['United Airlines', 'Uber']],
		['uber,', ['Uber']],
		[' , ', ['United Airlines', 'United Rentals', 'Uber', 'Cafe']],
	]) {
		type(window, window.document.querySelector('[type=search]'), search);
		await until(() => String(column(window, 3)) === String(names));
	}
});

test('transfers and card payments can be hidden, and leave the total', async (t) => {
	await Bank.create('Chase', 'SECRET-a', 'a');
	const trans = [
		['Cafe', 5, 'FOOD_AND_DRINK_COFFEE'],
		['Uncategorized', 3, null],
		['Student Loan', 10, 'LOAN_PAYMENTS_STUDENT_LOAN_PAYMENT'],
		['Card Payment', 100, 'LOAN_PAYMENTS_CREDIT_CARD_PAYMENT'],
		['To Savings', 200, 'TRANSFER_OUT_SAVINGS'],
		['From Savings', -50, 'TRANSFER_IN_SAVINGS'],
	].map(([name, amount, detailed], i) => ({
		transaction_id: name, date: daysAgo(i + 1), amount, name,
		personal_finance_category: detailed && { detailed },
	}));
	t.mock.method(plaid, 'getTransactions', async () => ({ transactions: trans, accounts: [] }));

	const window = await openPage();
	const checkbox = window.document.querySelector('[type=checkbox]');
	assert.equal(column(window, 3).length, 6);
	assert.equal(totalRow(window)[2], '-$268.00');

	checkbox.click();
	await until(() => column(window, 3).length === 3);
	assert.deepEqual(column(window, 3), ['Cafe', 'Uncategorized', 'Student Loan']);
	assert.equal(totalRow(window)[2], '-$18.00');

	checkbox.click();
	await until(() => column(window, 3).length === 6);
});

test('custom dates limit the rows but not the balances', async () => {
	await Bank.create('Chase', 'SECRET-a', 'a');
	const window = await openPage();
	chooseDates(window, 'custom');
	await until(() => window.document.querySelectorAll('[type=date]').length === 2);

	const [from, to] = window.document.querySelectorAll('[type=date]');
	type(window, to, daysAgo(2));
	await until(() => column(window, 3).length === 4);
	type(window, from, daysAgo(3));
	await until(() => column(window, 3).length === 2);
	await until(() => plaid.getTransactions.mock.calls.at(-1).arguments[1] === daysAgo(3));
	await until(() => summaryOf(window) !== 'Loading...');

	assert.deepEqual(column(window, 3), ['Uber', 'SparkFun']);
	assert.deepEqual(column(window, 5), ['$100.00', '$410.00']);

	// a half-typed year changes nothing
	const calls = plaid.getTransactions.mock.callCount();
	type(window, from, '0002-01-01');
	await sleep(50);
	assert.equal(plaid.getTransactions.mock.callCount(), calls);
});

test('a slow response for old dates is ignored', async (t) => {
	await Bank.create('Chase', 'SECRET-a', 'a');
	const window = await openPage();
	const working = plaid.getTransactions;

	// 90 days fails late, after 30 days has already loaded
	let failSlowly;
	t.mock.method(plaid, 'getTransactions', (token, start) => (
		start === daysAgo(90) ? new Promise((_, reject) => { failSlowly = reject; }) : working(token)
	));
	chooseDates(window, '90-days');
	await until(() => failSlowly);
	chooseDates(window, '30-days');
	await until(() => summaryOf(window) !== 'Loading...');

	failSlowly(new Error('too late'));
	await sleep(50);
	assert.equal(errorOn(window), undefined);
	assert.deepEqual(column(window, 3), NEWEST_FIRST);
});

test('closing Plaid without linking lets you try again', async () => {
	const window = await openPage();
	const button = window.document.querySelector('button');
	const { onExit } = await clickAddBank(window);
	await until(() => button.disabled);

	onExit(null);
	await until(() => !button.disabled);
	assert.equal(errorOn(window), undefined);
});

test('a bank that cannot be saved shows an error', async (t) => {
	t.mock.method(Bank, 'create', async () => { throw new Error('db down'); });
	const window = await openPage();
	const { onSuccess } = await clickAddBank(window);

	await onSuccess('a', { institution: { name: 'Chase' } });
	await until(() => errorOn(window));
	assert.equal(errorOn(window), 'Could not save your bank: An unexpected error occurred');
	await until(() => !window.document.querySelector('button').disabled);
});

test('adding a bank that is already linked asks first', async () => {
	await Bank.create('Chase', 'SECRET-a', 'a');
	const window = await openPage();
	const asks = () => window.document.body.textContent.includes('Chase is already linked');
	const exchanges = plaid.exchangePublicToken.mock.callCount();

	const first = await clickAddBank(window);
	await first.onSuccess('b', { institution: { name: 'Chase' } });
	await until(asks);
	click(window, "Don't add");
	await until(() => !asks());
	assert.equal((await Bank.findAll()).length, 1);
	assert.equal(plaid.exchangePublicToken.mock.callCount(), exchanges, 'used up a login');

	const second = await clickAddBank(window);
	await second.onSuccess('c', { institution: { name: 'Chase' } });
	await until(asks);
	click(window, 'Add anyway');
	await until(() => column(window, 3).length === 10);
	assert.ok(!asks());
	assert.equal(errorOn(window), undefined);
	assert.equal((await Bank.findAll()).length, 2);
});

test('an expired bank can be reconnected without adding it twice', async (t) => {
	await Bank.create('Chase', 'SECRET-a', 'a');
	const working = plaid.getTransactions;
	let expired = true;
	t.mock.method(plaid, 'getTransactions', async token => {
		if (expired) throw plaidError('ITEM_LOGIN_REQUIRED', 'login expired');
		return working(token);
	});

	const window = await openPage();
	assert.match(errorOn(window), /Chase: your login has expired/);

	const { onSuccess } = await openPlaid(window, 'Reconnect');
	assert.equal(plaid.createLinkToken.mock.calls.at(-1).arguments[0], 'SECRET-a');

	expired = false;
	await onSuccess('ignored', {});
	await until(() => column(window, 3).length === 5);
	assert.equal(errorOn(window), undefined);
	assert.equal((await Bank.findAll()).length, 1);
});

test('a bank Plaid is still loading appears by itself', async (t) => {
	await Bank.create('Chase', 'SECRET-a', 'a');
	const working = plaid.getTransactions;
	let ready = false;
	t.mock.method(plaid, 'getTransactions', async token => {
		if (!ready) throw plaidError('PRODUCT_NOT_READY', 'not ready');
		return working(token);
	});

	const window = await openPage();
	assert.match(window.document.querySelector('.message').textContent, /Chase: getting/);

	ready = true;
	await until(() => column(window, 3).length === 5);
	assert.equal(errorOn(window), undefined);
});

test('a card can be removed in the menu and added back', async () => {
	await Bank.create('Chase', 'SECRET-a', 'a');
	const window = await openPage();
	assert.match(window.document.querySelector('.menu').textContent, /Chase.*Checking 0000.*Credit Card 3333/);
	assert.equal(window.document.querySelector('.message'), null);

	click(window, 'Remove card');
	await until(() => column(window, 3).length === 2);
	assert.deepEqual(column(window, 3), ['SparkFun', 'Card Payment']);
	assert.deepEqual(column(await openPage(), 3), ['SparkFun', 'Card Payment']);

	click(window, 'Add back');
	await until(() => column(window, 3).length === 5);
});

test('removing a bank asks first, then takes its transactions away', async () => {
	await Bank.create('Chase', 'SECRET-a', 'a');
	await Bank.create('Ally', 'SECRET-b', 'b');
	const window = await openPage();
	const has = label => window.document.body.textContent.includes(label);

	click(window, 'Remove bank');
	await until(() => has('Yes, remove'));
	click(window, 'Cancel');
	await until(() => !has('Yes, remove'));
	assert.equal((await Bank.findAll()).length, 2);

	click(window, 'Remove bank');
	await until(() => has('Yes, remove'));
	click(window, 'Yes, remove');
	await until(() => column(window, 3).length === 5);
	assert.deepEqual((await Bank.findAll()).map(bank => bank.name), ['Ally']);
	assert.ok(!has('Chase'));
});

test('date ranges cover the right days', async () => {
	for (const [today, range, start, end] of [
		['2026-01-15', '30-days', '2025-12-16', '2026-01-15'],
		['2026-01-15', '90-days', '2025-10-17', '2026-01-15'],
		['2026-01-15', 'this-month', '2026-01-01', '2026-01-31'],
		['2026-01-15', 'last-month', '2025-12-01', '2025-12-31'],
		['2026-03-31', 'last-month', '2026-02-01', '2026-02-28'],
	]) {
		const window = await openPage('/', today);
		chooseDates(window, range);
		chooseDates(window, 'custom');
		await until(() => window.document.querySelectorAll('[type=date]').length === 2);
		const shown = [...window.document.querySelectorAll('[type=date]')].map(input => input.value);
		assert.deepEqual(shown, [start, end], `${range} on ${today}`);
	}
});

test('every CSS variable used is defined', () => {
	const css = fs.readFileSync(path.join(__dirname, '../client/src/style.css'), 'utf8');

	const defined = new Set([...css.matchAll(/(--[\w-]+):/g)].map(m => m[1]));
	const used = new Set([...css.matchAll(/var\((--[\w-]+)/g)].map(m => m[1]));
	assert.deepEqual([...used].filter(name => !defined.has(name)), []);
	assert.deepEqual([...defined].filter(name => !used.has(name)), []);
});

// vim: set ts=2 sw=2 sts=2 noet filetype=javascript:
