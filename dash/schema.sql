-- Aggregate database schema. Safe to re-run: it never drops data.
-- Usage: sudo mariadb authdb < schema.sql

-- One row per bank login linked through Plaid
CREATE TABLE IF NOT EXISTS banks (
	id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
	name VARCHAR(255) NOT NULL,
	access_token VARCHAR(511) NOT NULL,
	item_id VARCHAR(255) NOT NULL UNIQUE,
	created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Cards removed from view. Plaid can only cancel access to a whole bank.
CREATE TABLE IF NOT EXISTS hidden_cards (
	account_id VARCHAR(255) PRIMARY KEY,
	bank_id INT UNSIGNED NOT NULL,
	FOREIGN KEY (bank_id) REFERENCES banks (id) ON DELETE CASCADE
);

-- Columns of the transactions table, shown in order of position
CREATE TABLE IF NOT EXISTS table_columns (
	name VARCHAR(32) PRIMARY KEY,
	label VARCHAR(64) NOT NULL,
	position INT UNSIGNED NOT NULL
);

-- Starting order. IGNORE keeps the order you chose when this is re-run.
INSERT IGNORE INTO table_columns (name, label, position) VALUES
	('card', 'Card', 1),
	('date', 'Date', 2),
	('amount', 'Amount', 3),
	('merchant', 'Merchant', 4),
	('old_balance', 'Old Balance', 5),
	('new_balance', 'New Balance', 6);
