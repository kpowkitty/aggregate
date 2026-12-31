/**
	* Main server driver/bootstrap for Aggregate.
	* @file /server317.js
	*/
'use strict';

const app = require('./app.js');
const { PORT } = require('./config.js');

// Finally, start server. Only this computer can connect, as there is no login.
app.listen(PORT, 'localhost', err => {
	if (err) throw err;
	console.log(`Server running on http://localhost:${PORT}/`);
});

// vim: set ts=2 sw=2 sts=2 noet filetype=javascript:
