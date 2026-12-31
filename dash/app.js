/**
	* Express application setup for Aggregate.
	* @file /app.js
	*/
'use strict';

const path = require('path');
const express = require('express');
const { requireLocalHost, errorHandler } = require('./routes/middleware.js');

// create Express.js application
const app = express();

app.use(requireLocalHost);
app.use(express.json());

// The React page, built from client/ by Vite
app.use(express.static(path.join(__dirname, 'dist')));
app.use('/api', require('./routes/api.js'));

// Use error handling middleware
app.use(errorHandler);

module.exports = app;

// vim: set ts=2 sw=2 sts=2 noet filetype=javascript:
