/**
  * Server configuration for Aggregate backend, read from .env.
  * @file /config.js
  */
'use strict';

require('dotenv').config();

const env = process.env;

module.exports = {
	PORT: env.PORT || env.APP_PORT || 8317,

	// Only this computer can connect. Containers need 0.0.0.0, and rely on
	// compose.yaml to keep others out.
	LISTEN_HOST: env.LISTEN_HOST || 'localhost',

	// Encrypts bank access tokens in the database, as 64 hex digits
	TOKEN_KEY: env.TOKEN_KEY || '',

	db: {
		host: env.DB_HOST || 'localhost',
		user: env.DB_USER || 'root',
		password: env.DB_PASSWORD || '',
		database: env.DB_NAME || 'authdb',
	},

	plaid: {
		clientId: env.PLAID_CLIENT_ID,
		secret: env.PLAID_SECRET,
		env: env.PLAID_ENV || 'sandbox',
		language: env.PLAID_LANGUAGE || 'en',

		// PLAID_PRODUCTS is a comma-separated list of products to use when
		// initializing Link. The app needs 'transactions'.
		products: (env.PLAID_PRODUCTS || 'transactions').split(','),

		// PLAID_COUNTRY_CODES is a comma-separated list of countries for which
		// users will be able to select institutions from.
		countryCodes: (env.PLAID_COUNTRY_CODES || 'US').split(','),

		// The OAuth redirect flow requires an endpoint on the developer's website
		// that the bank website should redirect to. You will need to configure
		// this redirect URI for your client ID through the Plaid developer
		// dashboard at https://dashboard.plaid.com/team/api.
		redirectUri: env.PLAID_REDIRECT_URI || '',
	},
};

// vim: set ts=2 sw=2 sts=2 noet filetype=javascript:
