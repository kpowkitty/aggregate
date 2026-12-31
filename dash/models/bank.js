/**
	* Linked banks in the database. Access tokens are encrypted there.
	* @file /models/bank.js
	*/
'use strict';

const db = require('../db.js');
const { encrypt, decrypt } = require('../services/secrets.js');

// Turn a database row into a bank with a usable access token
function fromRow(row) {
	return { ...row, access_token: decrypt(row.access_token) };
}

/**
 * Get every linked bank, oldest first
 * @returns {Promise<Object[]>} Each bank's id, name and access_token
 */
async function findAll() {
	const [rows] = await db.query('SELECT id, name, access_token FROM banks ORDER BY id');
	return rows.map(fromRow);
}

/**
 * Get one linked bank
 * @param {number} id - Bank ID
 * @returns {Promise<Object|undefined>} The bank, if there is one
 */
async function findById(id) {
	const [rows] = await db.execute('SELECT id, name, access_token FROM banks WHERE id = ?', [id]);
	return rows.map(fromRow)[0];
}

/**
 * Check whether a bank is already linked
 * @param {string} name - Bank name
 * @returns {Promise<boolean>} True if there is a bank with this name
 */
async function isLinked(name) {
	const [rows] = await db.execute('SELECT id FROM banks WHERE name = ? LIMIT 1', [name]);
	return rows.length > 0;
}

/**
 * Save a newly linked bank
 * @param {string} name - Bank name to display
 * @param {string} accessToken - Plaid access token
 * @param {string} itemId - Plaid item ID
 * @returns {Promise<void>}
 */
async function create(name, accessToken, itemId) {
	await db.execute(
		'INSERT INTO banks (name, access_token, item_id) VALUES (?, ?, ?)',
		[name, encrypt(accessToken), itemId],
	);
}

/**
 * Delete a bank
 * @param {number} id - Bank ID
 * @returns {Promise<void>}
 */
async function remove(id) {
	await db.execute('DELETE FROM banks WHERE id = ?', [id]);
}

/**
 * Get the cards removed from view, for every bank
 * @returns {Promise<Set<string>>} Plaid account IDs
 */
async function findHiddenCards() {
	const [rows] = await db.query('SELECT account_id FROM hidden_cards');
	return new Set(rows.map(row => row.account_id));
}

/**
 * Remove a card from view, or add it back
 * @param {number} bankId - Bank the card belongs to
 * @param {string} accountId - Plaid account ID
 * @param {boolean} hidden - Whether to hide it
 * @returns {Promise<void>}
 */
async function setCardHidden(bankId, accountId, hidden) {
	await db.execute(hidden
		? 'INSERT IGNORE INTO hidden_cards (bank_id, account_id) VALUES (?, ?)'
		: 'DELETE FROM hidden_cards WHERE bank_id = ? AND account_id = ?', [bankId, accountId]);
}

module.exports = { findAll, findById, isLinked, create, remove, findHiddenCards, setCardHidden };

// vim: set ts=2 sw=2 sts=2 noet filetype=javascript:
