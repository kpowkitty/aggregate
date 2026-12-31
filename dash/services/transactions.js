/**
	* Prepare transactions for display.
	* @file /services/transactions.js
	*/
'use strict';

/**
 * Add the account mask and running balances to each transaction
 * @param {Object[]} trans - Transactions from Plaid
 * @param {Object[]} accounts - Accounts from Plaid
 * @returns {Object[]} The same transactions, in their original order
 */
function addBalances(trans, accounts) {
	const accById = new Map(accounts.map(acc => [acc.account_id, acc]));
	const running = new Map();
	const newestFirst = [...trans].sort((a, b) => new Date(b.date) - new Date(a.date));

	// walk back from the current balance, newest transaction first
	newestFirst.forEach(t => {
		const acc = accById.get(t.account_id);
		if (!acc) return;

		t.account_mask = acc.mask;

		// pending transactions aren't in the current balance yet
		if (t.pending || acc.balances.current === null) return;

		// spending raises the balance owed on credit and loan accounts
		const owed = acc.type === 'credit' || acc.type === 'loan';
		const after = running.get(t.account_id) ?? acc.balances.current;
		const before = owed ? after - t.amount : after + t.amount;

		t.account_balance_after = after;
		t.account_balance_before = before;
		running.set(t.account_id, before);
	});

	return trans;
}

/**
 * Make money in positive and money out negative. Plaid does the opposite.
 * @param {Object[]} trans - Transactions with Plaid's amounts
 * @returns {Object[]} Copies with their amounts flipped
 */
function flipAmounts(trans) {
	return trans.map(t => ({ ...t, amount: -t.amount }));
}

module.exports = { addBalances, flipAmounts };

// vim: set ts=2 sw=2 sts=2 noet filetype=javascript:
