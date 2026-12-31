/**
	* Main server driver/bootstrap for Aggregate.
	* @file /server317.js
	*/
'use strict';

const app = require('./app.js');
const { PORT, LISTEN_HOST } = require('./config.js');

// Finally, start server
app.listen(PORT, LISTEN_HOST, err => {
	if (err) throw err;
	console.log(`Server running on http://localhost:${PORT}/`);
});

// vim: set ts=2 sw=2 sts=2 noet filetype=javascript:
