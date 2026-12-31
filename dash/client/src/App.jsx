/**
	* The page: linked banks, and everything that talks to the server or Plaid.
	* @file /client/src/App.jsx
	*/
import { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import Table, { DEFAULT_RANGE, datesOf } from './Table.jsx';
import './style.css';

// How often to check on a bank that Plaid is still loading
const PENDING_RETRY_MS = 3000;

/**
 * Send a request to our server
 * @param {string} method - HTTP method
 * @param {string} path - Path under /api
 * @param {Object} data - JSON to send, if any
 * @returns {Promise<Object>} The response body. Errors have the HTTP status.
 */
async function api(method, path, data) {
	const res = await fetch(`/api${path}`, {
		method,
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(data),
	});
	const body = await res.json().catch(() => ({}));
	if (!res.ok) {
		const err = new Error(body.error || 'Could not reach the server');
		throw Object.assign(err, { status: res.status });
	}
	return body;
}

function App() {
	const [banks, setBanks] = useState([]);
	const [columns, setColumns] = useState([]);
	const [dates, setDates] = useState(() => datesOf(DEFAULT_RANGE));
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState('');
	const [duplicate, setDuplicate] = useState(null);	// bank waiting for a yes or no
	const latestLoad = useRef(0);

	const loadBanks = useCallback(async () => {
		// if the dates change while loading, only the newest response counts
		const load = ++latestLoad.current;
		const isLatest = () => load === latestLoad.current;

		setLoading(true);
		try {
			const newBanks = await api('GET', `/banks?start=${dates.start}`);
			if (!isLatest()) return;
			setBanks(newBanks);
			setError('');
		} catch (err) {
			if (!isLatest()) return;
			setError(err.message);
		}
		setLoading(false);
	}, [dates.start]);

	useEffect(() => { loadBanks(); }, [loadBanks]);
	useEffect(() => {
		api('GET', '/columns').then(setColumns).catch(err => setError(err.message));
	}, []);

	// a newly linked bank takes a moment, so check again until it's ready
	useEffect(() => {
		if (!banks.some(bank => bank.pending)) return;
		const timer = setTimeout(loadBanks, PENDING_RETRY_MS);
		return () => clearTimeout(timer);
	}, [banks, loadBanks]);

	/**
	 * Wait for a change to be saved, and show an error if it isn't
	 * @param {string} what - What we're doing, to finish "Could not ..."
	 * @param {Promise} change - The request
	 * @returns {Promise<boolean>} True if it was saved
	 */
	async function attempt(what, change) {
		try {
			await change;
			return true;
		} catch (err) {
			setError(`Could not ${what}: ${err.message}`);
			return false;
		}
	}

	// the server answers 409 if the bank is already linked, so we can ask first
	async function saveBank(bank) {
		setDuplicate(null);
		const request = api('POST', '/banks', bank).catch(err => {
			if (err.status !== 409) throw err;
			setDuplicate(bank);
		});
		if (await attempt('save your bank', request)) await loadBanks();
	}

	function addBank(publicToken, metadata) {
		return saveBank({ public_token: publicToken, name: metadata.institution?.name });
	}

	async function removeBank(bank) {
		if (await attempt(`remove ${bank.name}`, api('DELETE', `/banks/${bank.id}`))) await loadBanks();
	}

	async function hideCard(bank, card, hidden) {
		const request = api('PUT', `/banks/${bank.id}/cards/${card.id}`, { hidden });
		if (await attempt(`change ${card.name}`, request)) await loadBanks();
	}

	// show the new order right away, but go back if the database doesn't take it
	async function changeColumns(newColumns) {
		setColumns(newColumns);
		const request = api('PUT', '/columns', newColumns.map(column => column.name));
		if (!await attempt('save the column order', request)) setColumns(columns);
	}

	return (
		<>
			<header className="top-bar">
				<h1>Aggregate</h1>
				<div className="actions">
					<PlaidButton label="Add bank" path="/link_token" onSuccess={addBank} onError={setError} />
					<BankMenu banks={banks} onRemoveBank={removeBank} onHideCard={hideCard} />
				</div>
			</header>

			<main className="content">
				{error && <p className="message message-error" role="alert">{error}</p>}
				{duplicate && (
					<div className="message" role="alert">
						{duplicate.name} is already linked. Adding it again uses up another Plaid
						login, so only do it for a different username.
						<button
							className="btn"
							onClick={() => saveBank({ ...duplicate, allowDuplicate: true })}
						>
							Add anyway
						</button>
						<button className="btn" onClick={() => setDuplicate(null)}>Don't add</button>
					</div>
				)}
				{banks.map(bank => (
					<BankStatus key={bank.id} bank={bank} onReconnected={loadBanks} onError={setError} />
				))}
				{columns.length > 0 && (
					<Table
						banks={banks}
						columns={columns}
						onColumns={changeColumns}
						dates={dates}
						onDates={setDates}
						loading={loading}
					/>
				)}
			</main>
		</>
	);
}

/**
 * Message for a bank that needs attention, otherwise nothing
 * @param {Object} bank - Bank from the server
 * @param {Function} onReconnected - Called once the bank is logged in again
 * @param {Function} onError - Called with a message if something goes wrong
 */
function BankStatus({ bank, onReconnected, onError }) {
	const problem = bank.needsLogin ? 'your login has expired.' : bank.error;
	const status = problem || (bank.pending && 'getting your transactions...');
	if (!status) return null;

	return (
		<div className={problem ? 'message message-error' : 'message'}>
			{bank.name}: {status}
			{bank.needsLogin && (
				<PlaidButton
					label="Reconnect"
					path={`/banks/${bank.id}/link_token`}
					onSuccess={onReconnected}
					onError={onError}
				/>
			)}
		</div>
	);
}

/**
 * Hamburger button that opens a menu of linked banks and their cards. The
 * browser handles opening it, and closing it on Escape or a click outside.
 * @param {Object[]} banks - Banks with their cards
 * @param {Function} onRemoveBank - Called with the bank to remove
 * @param {Function} onHideCard - Called with a bank, its card, and whether to hide it
 */
function BankMenu({ banks, onRemoveBank, onHideCard }) {
	return (
		<>
			<button className="btn" popoverTarget="bank-menu" aria-label="Your banks">☰</button>

			<div id="bank-menu" className="menu" popover="auto">
				{banks.length === 0 && <p>No banks linked yet.</p>}
				{banks.map(bank => (
					<section key={bank.id}>
						<div className="menu-row menu-bank">
							<h2>{bank.name}</h2>
							<RemoveBankButton onRemove={() => onRemoveBank(bank)} />
						</div>
						{bank.cards.map(card => (
							<div key={card.id} className={card.hidden ? 'menu-row menu-hidden' : 'menu-row'}>
								<span>{card.name} {card.mask}</span>
								<button className="btn" onClick={() => onHideCard(bank, card, !card.hidden)}>
									{card.hidden ? 'Add back' : 'Remove card'}
								</button>
							</div>
						))}
					</section>
				))}
			</div>
		</>
	);
}

/**
 * Button to remove a bank, which asks first
 * @param {Function} onRemove - Called once it's confirmed
 */
function RemoveBankButton({ onRemove }) {
	const [confirming, setConfirming] = useState(false);

	if (!confirming) {
		return <button className="btn" onClick={() => setConfirming(true)}>Remove bank</button>;
	}
	return (
		<div className="actions">
			<button className="btn btn-danger" onClick={onRemove}>Yes, remove</button>
			{/* takes the place of Remove, so a double click can't remove a bank */}
			<button className="btn" onClick={() => setConfirming(false)}>Cancel</button>
		</div>
	);
}

/**
 * Button that opens Plaid's popup
 * @param {string} label - Button text
 * @param {string} path - Where to get the token to open Plaid with
 * @param {Function} onSuccess - Called with Plaid's public token and metadata. Shows its own errors.
 * @param {Function} onError - Called with a message if Plaid itself fails
 */
function PlaidButton({ label, path, onSuccess, onError }) {
	const [busy, setBusy] = useState(false);

	function fail(message) {
		onError(message);
		setBusy(false);
	}

	async function finish(publicToken, metadata) {
		await onSuccess(publicToken, metadata);
		setBusy(false);
	}

	async function openPlaid() {
		if (!window.Plaid) return fail('Plaid did not load. Check your connection and refresh.');

		setBusy(true);
		onError('');
		try {
			const { link_token } = await api('POST', path);
			window.Plaid.create({
				token: link_token,
				onSuccess: finish,
				// closed without finishing; err is null if they just changed their mind
				onExit: err => fail(err?.display_message || err?.error_message || ''),
			}).open();
		} catch (err) {
			fail(`Could not open Plaid: ${err.message}`);
		}
	}

	return (
		<button className="btn btn-primary" onClick={openPlaid} disabled={busy}>{label}</button>
	);
}

createRoot(document.getElementById('root')).render(<App />);

// vim: set ts=2 sw=2 sts=2 noet filetype=javascript:
