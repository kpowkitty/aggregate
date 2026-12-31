/**
	* Columns of the transactions table, in the database.
	* @file /models/column.js
	*/
'use strict';

const db = require('../db.js');

/**
 * Get the columns in the order they're shown
 * @returns {Promise<Object[]>} Each column's name and label
 */
async function findAll() {
	const [rows] = await db.query('SELECT name, label FROM table_columns ORDER BY position');
	return rows;
}

/**
 * Save a new column order
 * @param {string[]} names - Every column name, in the new order
 * @returns {Promise<void>}
 */
async function saveOrder(names) {
	// FIELD gives each name's place in the list, starting from 1
	await db.query('UPDATE table_columns SET position = FIELD(name, ?)', [names]);
}

module.exports = { findAll, saveOrder };

// vim: set ts=2 sw=2 sts=2 noet filetype=javascript:
