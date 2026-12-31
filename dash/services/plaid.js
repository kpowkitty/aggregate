/**
	* All calls to the Plaid API.
	* @file /services/plaid.js
	*/
'use strict';

const { Configuration, PlaidApi, PlaidEnvironments } = require('plaid');
const config = require('../config.js').plaid;

// Most transactions Plaid returns at once
const PAGE_SIZE = 500;

// History to ask for when a bank is linked. This is Plaid's maximum, and it
// can't be raised later without linking the bank again.
const HISTORY_DAYS = 730;

// Plaid wants an ID for whoever is linking; each copy of the app has one owner
const USER_ID = 'local';

const client = new PlaidApi(new Configuration({
	basePath: PlaidEnvironments[config.env],
	baseOptions: {
		headers: {
			'PLAID-CLIENT-ID': config.clientId,
			'PLAID-SECRET': config.secret,
			'Plaid-Version': '2020-09-14',
		},
	},
}));

/**
 * Get the details Plaid sent with an error
 * @param {Error} err - Any error
 * @returns {Object|undefined} Plaid's error, if it is one
 */
function errorOf(err) {
	return err.response?.data;
}

/**
 * Create a token to open Plaid Link with
 * @param {string} accessToken - Bank to log in to again; leave out to add a new one
 * @returns {Promise<string>} The link token
 */
async function createLinkToken(accessToken) {
	const request = {
		user: { client_user_id: USER_ID },
		client_name: 'Aggregate',
		country_codes: config.countryCodes,
		language: config.language,
	};

	// products and history are only chosen when a bank is first linked
	if (accessToken) {
		request.access_token = accessToken;
	} else {
		request.products = config.products;
		request.transactions = { days_requested: HISTORY_DAYS };
	}

	if (config.redirectUri !== '') {
		request.redirect_uri = config.redirectUri;
	}

	const res = await client.linkTokenCreate(request);
	return res.data.link_token;
}

/**
 * Exchange the public token from Plaid Link for a permanent one
 * @param {string} publicToken - Public token from Plaid Link
 * @returns {Promise<Object>} The accessToken and itemId
 */
async function exchangePublicToken(publicToken) {
	const res = await client.itemPublicTokenExchange({ public_token: publicToken });
	return { accessToken: res.data.access_token, itemId: res.data.item_id };
}

/**
 * Get all transactions since a date, and the accounts they belong to
 * @param {string} accessToken - Plaid access token
 * @param {string} start - First date to include, as YYYY-MM-DD
 * @returns {Promise<Object>} The transactions and accounts
 */
async function getTransactions(accessToken, start) {
	const today = new Date().toISOString().slice(0, 10);
	const transactions = [];
	let page;

	// Plaid returns one page at a time
	do {
		const res = await client.transactionsGet({
			access_token: accessToken,
			start_date: start,
			end_date: today,
			options: { count: PAGE_SIZE, offset: transactions.length },
		});
		page = res.data;
		transactions.push(...page.transactions);
	} while (page.transactions.length > 0 && transactions.length < page.total_transactions);

	return { transactions, accounts: page.accounts };
}

/**
 * Cancel our access to a bank, so its access token stops working
 * @param {string} accessToken - Plaid access token
 * @returns {Promise<void>}
 */
async function removeBank(accessToken) {
	try {
		await client.itemRemove({ access_token: accessToken });
	} catch (err) {
		// already cancelled, which is what we wanted
		if (errorOf(err)?.error_code !== 'ITEM_NOT_FOUND') throw err;
	}
}

module.exports = {
	errorOf,
	createLinkToken,
	exchangePublicToken,
	getTransactions,
	removeBank,
};

// vim: set ts=2 sw=2 sts=2 noet filetype=javascript:
