/**
	* Encrypts what we keep in the database, using TOKEN_KEY from .env.
	* @file /services/secrets.js
	*/
'use strict';

const crypto = require('node:crypto');
const { TOKEN_KEY } = require('../config.js');

// GCM also detects a wrong key or changed data when decrypting
const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12;
const TAG_BYTES = 16;

if (!/^[0-9a-f]{64}$/i.test(TOKEN_KEY)) {
	throw new Error('Set TOKEN_KEY in .env to 64 hex digits. See db-instructions.md');
}
const key = Buffer.from(TOKEN_KEY, 'hex');

/**
 * Encrypt text
 * @param {string} text - Text to encrypt
 * @returns {string} The IV, tag and encrypted text, as base64
 */
function encrypt(text) {
	// must be different every time, but isn't secret
	const iv = crypto.randomBytes(IV_BYTES);
	const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
	const data = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
	return Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64');
}

/**
 * Decrypt text from encrypt(). Throws if the key is wrong or it was changed.
 * @param {string} stored - Result of encrypt()
 * @returns {string} The original text
 */
function decrypt(stored) {
	const bytes = Buffer.from(stored, 'base64');
	const iv = bytes.subarray(0, IV_BYTES);
	const tag = bytes.subarray(IV_BYTES, IV_BYTES + TAG_BYTES);
	const data = bytes.subarray(IV_BYTES + TAG_BYTES);

	const decipher = crypto.createDecipheriv(ALGORITHM, key, iv, { authTagLength: TAG_BYTES });
	decipher.setAuthTag(tag);
	return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
}

module.exports = { encrypt, decrypt };

// vim: set ts=2 sw=2 sts=2 noet filetype=javascript:
