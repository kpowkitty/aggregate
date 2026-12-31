Create the database and a user for the app, with your own password:

```sh
sudo mariadb -e "CREATE DATABASE IF NOT EXISTS authdb;
  CREATE USER IF NOT EXISTS 'agg'@'localhost' IDENTIFIED BY 'change-me';
  GRANT ALL ON authdb.* TO 'agg'@'localhost';"
```

Then create or upgrade the tables:

```sh
sudo mariadb authdb < schema.sql
```

Then add a key to `.env`, to encrypt your bank access tokens in the database:

```sh
printf '\nTOKEN_KEY=%s\n' "$(openssl rand -hex 32)" >> .env
```

Only do this once, and keep the key private. If you lose or change it, you have
to link your banks again.
