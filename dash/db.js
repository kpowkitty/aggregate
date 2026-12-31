/**
	* Shared database connection pool.
	* @file /db.js
	*/
'use strict';

const mysql = require('mysql2/promise');
const config = require('./config.js');

module.exports = mysql.createPool(config.db);

// vim: set ts=2 sw=2 sts=2 noet filetype=javascript:
