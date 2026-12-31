# Aggregate

A personal finance dashboard that runs on your own computer. Link your banks once
through [Plaid](https://plaid.com) and see all your recent transactions and
running balances in one table.

There is no login, so only the computer it runs on can open it. Everyone runs
their own copy, with their own Plaid keys and database.

## Setup

### 1. Get Plaid keys

1. Create an account at [dashboard.plaid.com](https://dashboard.plaid.com).
2. Fill in the [Trial plan form](https://dashboard.plaid.com/trial-plan). It's
   free, for US and Canada. Don't request regular Production access, which can
   rule out the trial.
3. Once approved, get your client ID and **Production** secret from the Keys page.

The trial allows **10 bank logins in total**, and removing a bank doesn't give one
back. All your accounts under one username at a bank count as one login.

### 2. Install Docker or Podman

- **Mac:** install [Docker Desktop](https://www.docker.com/products/docker-desktop/)
  and open it.
- **Gentoo:** add `app-containers/podman wrapper` to your `package.use`, which
  gives Podman a `docker` command. Then install it with compose:

  ```sh
  sudo emerge --ask app-containers/podman app-containers/podman-compose
  ```

### 3. Add your keys

```sh
git clone https://github.com/kpowkitty/aggregate.git
cd aggregate/dash
```

Create a file named `.env` in `dash/`:

```sh
PLAID_CLIENT_ID=your client ID
PLAID_SECRET=your Production secret
PLAID_ENV=production
```

Then add a key that encrypts your bank access in the database. Only do this once:

```sh
printf '\nTOKEN_KEY=%s\n' "$(openssl rand -hex 32)" >> .env
```

Save a copy of `TOKEN_KEY` in a password manager. Without it you have to link
every bank again, which uses up more logins. Never commit or share `.env`.

### 4. Start it

```sh
./run.sh
```

Open <http://localhost:8317> and click **Add bank**. The first start takes about
15 seconds after the build, so refresh if you see an error.

## Everyday use

Run these in `dash/`:

| Command | What it does |
|---|---|
| `./run.sh` | Start, or update after a `git pull` |
| `docker compose down` | Stop. Your banks are kept. |
| `docker compose logs app` | Show errors |
| `./purge-docker.sh` | Remove the containers and images. Your banks are kept. |

**Don't run `docker compose down -v`.** It deletes your linked banks.

## Reading the table

- Money in is positive and money out is negative. The total is for the rows shown.
- On credit cards, the balances are what you owe.
- Pending transactions have no balance yet.
- Drag a column heading to move the column.
- Separate merchants with commas to search for several: `united, uber`.
- "Hide transfers and card payments" also hides deposits that Plaid labels as
  transfers.

## Moving your banks to another computer

This copies your linked banks without using more logins. It **replaces** any banks
on the new computer.

1. On the old computer, in `dash/`:

   ```sh
   docker compose exec -T db mariadb-dump -uagg -paggregate authdb \
     banks hidden_cards table_columns > banks_dump.sql
   ```

2. Copy `banks_dump.sql` and `.env` to `dash/` on the new computer. It needs the
   same `TOKEN_KEY`.
3. On the new computer, in `dash/`:

   ```sh
   ./run.sh
   docker compose exec -T db mariadb -uagg -paggregate authdb < banks_dump.sql
   ```

   If it can't connect, wait 15 seconds and run the second command again.
4. Delete `banks_dump.sql` from both computers.

Removing a bank on one computer also disconnects it on the other.

## Without containers

You need Node 26 and MariaDB. Set up the database with
[db-instructions.md](dash/db-instructions.md), and add its `DB_USER` and
`DB_PASSWORD` to `.env`. Then, in `dash/`:

```sh
npm install
npm start
```

To run the tests, create an `authdb_test` database that the same user can access,
then run `npm test`. They use fake banks and never contact Plaid.
