/**
	* The transactions table, with its filters, sorting and movable columns.
	* @file /client/src/Table.jsx
	*/
import { useState } from 'react';

/* Columns: labels and order come from the database */

const money = v => (v == null ? 'N/A' : `${v < 0 ? '-' : ''}$${Math.abs(v).toFixed(2)}`);

// Plaid's dates have no time zone, so don't let ours shift them by a day
const day = date => new Date(date).toLocaleDateString(undefined, { timeZone: 'UTC' });

const cardOf = t => `${t.bank} ${t.account_mask || 'N/A'}`;
const merchantOf = t => t.merchant_name || t.name || 'Unknown';

// Plaid's categories for money that only moves between accounts. Other loan
// payments, such as student loans, are real spending.
const TRANSFER = /^(TRANSFER_IN|TRANSFER_OUT|LOAN_PAYMENTS_CREDIT_CARD_PAYMENT)/;
const isTransfer = t => TRANSFER.test(t.personal_finance_category?.detailed);

// Cell text for each column name in the database
const CELL_TEXT = {
	card: cardOf,
	date: t => day(t.date),
	amount: t => money(t.amount),
	merchant: merchantOf,
	old_balance: t => money(t.account_balance_before),
	new_balance: t => money(t.account_balance_after),
};

/* Sorting */

const byText = (a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' });
const byDate = (a, b) => new Date(a.date) - new Date(b.date);
const byAmount = (a, b) => a.amount - b.amount;
const byMerchant = (a, b) => byText(merchantOf(a), merchantOf(b));
const byCard = (a, b) => byText(cardOf(a), cardOf(b));
const reverse = compare => (a, b) => compare(b, a);

const newestFirst = reverse(byDate);
const DEFAULT_SORT = 'date-desc';

// Label and compare function for each sort option, in menu order
const SORTS = {
	'date-desc': ['Date (Newest First)', newestFirst],
	'date-asc': ['Date (Oldest First)', byDate],
	'amount-desc': ['Amount (Most Money In First)', reverse(byAmount)],
	'amount-asc': ['Amount (Most Money Out First)', byAmount],
	'merchant-asc': ['Merchant (A to Z)', byMerchant],
	'merchant-desc': ['Merchant (Z to A)', reverse(byMerchant)],
	'card-asc': ['Card (A to Z)', byCard],
	'card-desc': ['Card (Z to A)', reverse(byCard)],
};

/** @returns {string} The sort option in the URL, or the default if it isn't valid */
function sortFromUrl() {
	const sort = new URLSearchParams(window.location.search).get('sort');
	return Object.hasOwn(SORTS, sort) ? sort : DEFAULT_SORT;
}

/* Date ranges */

export const DEFAULT_RANGE = '30-days';
const CUSTOM = 'custom';

// Rules out half-typed years, such as 0002
const EARLIEST = '2000-01-01';

// Label, start and end for each range, in menu order. Dates are a year, month
// and day; the day before the 1st is the last day of the month before.
const RANGES = {
	'30-days': ['Last 30 days', (y, m, d) => [[y, m, d - 30], [y, m, d]]],
	'90-days': ['Last 90 days', (y, m, d) => [[y, m, d - 90], [y, m, d]]],
	'this-month': ['This month', (y, m) => [[y, m, 1], [y, m + 1, 0]]],
	'last-month': ['Last month', (y, m) => [[y, m - 1, 1], [y, m, 0]]],
};

/**
 * Get the dates a range covers today
 * @param {string} range - Name of the range
 * @returns {Object} The start and end dates, as YYYY-MM-DD
 */
export function datesOf(range) {
	const now = new Date();
	const [start, end] = RANGES[range][1](now.getFullYear(), now.getMonth(), now.getDate())
		.map(parts => new Date(Date.UTC(...parts)).toISOString().slice(0, 10));
	return { start, end };
}

/**
 * @param {Object[]} banks - Banks with their transactions
 * @param {Object[]} columns - Columns, in the order to show them
 * @param {Function} onColumns - Called with the columns in a new order
 * @param {Object} dates - The start and end dates, as YYYY-MM-DD
 * @param {Function} onDates - Called with new dates
 * @param {boolean} loading - Whether transactions are still being fetched
 */
export default function Table({ banks, columns, onColumns, dates, onDates, loading }) {
	const [search, setSearch] = useState('');
	const [sort, setSort] = useState(sortFromUrl);
	const [hideTransfers, setHideTransfers] = useState(false);

	// "united, uber" finds merchants containing either one
	const terms = search.toLowerCase().split(',').map(term => term.trim()).filter(Boolean);
	const isWanted = merchant => (
		terms.length === 0 || terms.some(term => merchant.toLowerCase().includes(term))
	);

	// ties are newest first, such as one merchant's transactions
	const compare = SORTS[sort][1];
	const transactions = banks
		.flatMap(bank => bank.transactions.map(t => ({ ...t, bank: bank.name })))
		.filter(t => t.date >= dates.start && t.date <= dates.end)
		.filter(t => isWanted(merchantOf(t)))
		.filter(t => !(hideTransfers && isTransfer(t)))
		.sort((a, b) => compare(a, b) || newestFirst(a, b));

	const noMatches = banks.length > 0 ? 'No matching transactions.' : 'No transactions yet.';

	// money in minus money out, rounded because adding decimals isn't exact
	const total = Math.round(transactions.reduce((sum, t) => sum + t.amount, 0) * 100) / 100;

	// the total goes under Amount, and its label in the first other column
	const totalLabelColumn = columns.find(column => column.name !== 'amount').name;

	function totalText(name) {
		if (name === 'amount') return money(total);
		return name === totalLabelColumn ? 'Total' : '';
	}

	// keep the sort in the URL, so it survives a refresh
	function changeSort(newSort) {
		setSort(newSort);
		window.history.replaceState(null, '', `?sort=${newSort}`);
	}

	return (
		<>
			<div className="filters">
				<label className="field">
					Merchant:
					<input
						type="search"
						placeholder="united, uber"
						value={search}
						onChange={e => setSearch(e.target.value)}
					/>
				</label>
				<DateFilter dates={dates} onDates={onDates} />
				<Select label="Sort:" choices={SORTS} value={sort} onChange={changeSort} />
				<label className="field">
					<input
						type="checkbox"
						checked={hideTransfers}
						onChange={e => setHideTransfers(e.target.checked)}
					/>
					Hide transfers and card payments
				</label>

				<p className="summary" role="status">
					{loading ? 'Loading...' : `${transactions.length} transactions`}
				</p>
			</div>

			<table>
				<thead>
					<Headings columns={columns} onColumns={onColumns} />
				</thead>

				<tbody>
					{transactions.map(t => (
						<tr key={t.transaction_id}>
							{columns.map(({ name }) => <td key={name}>{CELL_TEXT[name](t)}</td>)}
						</tr>
					))}
					{transactions.length === 0 && (
						<tr>
							<td colSpan={columns.length} className="no-data">
								{loading ? 'Loading...' : noMatches}
							</td>
						</tr>
					)}
				</tbody>

				{transactions.length > 0 && (
					<tfoot>
						<tr>
							{columns.map(({ name }) => <td key={name}>{totalText(name)}</td>)}
						</tr>
					</tfoot>
				)}
			</table>
		</>
	);
}

/**
 * Menu with a label
 * @param {string} label - Text before the menu
 * @param {Object} choices - SORTS or RANGES
 * @param {string} value - Selected choice
 * @param {Function} onChange - Called with the new choice
 * @param {Object} children - More options to show at the end
 */
function Select({ label, choices, value, onChange, children }) {
	return (
		<label className="field">
			{label}
			<select value={value} onChange={e => onChange(e.target.value)}>
				{Object.entries(choices).map(([name, [text]]) => (
					<option key={name} value={name}>{text}</option>
				))}
				{children}
			</select>
		</label>
	);
}

/**
 * Menu of date ranges, with two date inputs when it's set to custom
 * @param {Object} dates - The start and end dates, as YYYY-MM-DD
 * @param {Function} onDates - Called with new dates
 */
function DateFilter({ dates, onDates }) {
	const [range, setRange] = useState(DEFAULT_RANGE);

	// custom starts from the dates already shown
	function changeRange(newRange) {
		setRange(newRange);
		if (newRange !== CUSTOM) onDates(datesOf(newRange));
	}

	function changeDate(name, { value, validity }) {
		if (value && validity.valid) onDates({ ...dates, [name]: value });
	}

	return (
		<>
			<Select label="Dates:" choices={RANGES} value={range} onChange={changeRange}>
				<option value={CUSTOM}>Custom</option>
			</Select>
			{range === CUSTOM && [['From:', 'start'], ['To:', 'end']].map(([label, name]) => (
				<label key={name} className="field">
					{label}
					<input
						type="date"
						min={EARLIEST}
						max={datesOf(DEFAULT_RANGE).end}
						defaultValue={dates[name]}
						onChange={e => changeDate(name, e.target)}
					/>
				</label>
			))}
		</>
	);
}

/**
 * Row of column headings, which can be dragged to move their columns
 * @param {Object[]} columns - Columns, in the order to show them
 * @param {Function} onColumns - Called with the columns in a new order
 */
function Headings({ columns, onColumns }) {
	const [dragged, setDragged] = useState(null);
	const [target, setTarget] = useState(null);

	function startDrag(e, name) {
		// some browsers only drag elements that carry data
		e.dataTransfer.setData('text/plain', name);
		setDragged(name);
	}

	function dragOver(e, name) {
		if (!dragged) return;
		e.preventDefault();	// allows dropping here
		setTarget(name);
	}

	// the dragged column takes the place of the one it's dropped on
	function drop(e, name) {
		if (!dragged) return;
		e.preventDefault();
		if (name !== dragged) {
			const place = columns.findIndex(column => column.name === name);
			const moved = columns.filter(column => column.name !== dragged);
			moved.splice(place, 0, columns.find(column => column.name === dragged));
			onColumns(moved);
		}
		endDrag();
	}

	function endDrag() {
		setDragged(null);
		setTarget(null);
	}

	function classOf(name) {
		if (name === dragged) return 'dragging';
		return name === target ? 'drop-target' : undefined;
	}

	return (
		<tr>
			{columns.map(({ name, label }) => (
				<th
					key={name}
					className={classOf(name)}
					title="Drag to move this column"
					draggable
					onDragStart={e => startDrag(e, name)}
					onDragOver={e => dragOver(e, name)}
					onDrop={e => drop(e, name)}
					onDragEnd={endDrag}
				>
					{label}
				</th>
			))}
		</tr>
	);
}

// vim: set ts=2 sw=2 sts=2 noet filetype=javascript:
