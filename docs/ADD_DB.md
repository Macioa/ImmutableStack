# Databases (add_db)

```bash
immutable -add_db events                 # <app>_events_db holding <App>.EventsRepo
immutable -add_db events -time_series    # also enables TimescaleDB when the server has it
immutable -add_db search -vector         # also enables pgvector (the server must have it)
```

Each database is its own umbrella app and release component, with its own repo and migrations. Databases are never combined: whether they share one Postgres server or each have their own is only a matter of settings.

## Connection settings

Every option has a shared setting, `DATABASE_<OPTION>`, overridden by a database's own, `<NAME>_DATABASE_<OPTION>`. `<NAME>` is the database name in capitals (`EVENTS`), or the app name for the main database (`MY_APP`).

| Option | Shared | Own (events) |
|---|---|---|
| Host | `DATABASE_HOST` | `EVENTS_DATABASE_HOST` |
| Port | `DATABASE_PORT` | `EVENTS_DATABASE_PORT` |
| User | `DATABASE_USER` | `EVENTS_DATABASE_USER` |
| Password | `DATABASE_PASSWORD` | `EVENTS_DATABASE_PASSWORD` |
| Database name | none (always the database's own) | `EVENTS_DATABASE_NAME` |
| Pool size | `DATABASE_POOL_SIZE` | `EVENTS_DATABASE_POOL_SIZE` |
| SSL | `DATABASE_SSL` | `EVENTS_DATABASE_SSL` |
| Certificate authority (PEM or a file) | `DATABASE_SSL_CA` | `EVENTS_DATABASE_SSL_CA` |
| Check the server's host name | `DATABASE_SSL_VERIFY_HOST` | `EVENTS_DATABASE_SSL_VERIFY_HOST` |
| IPv6 | `DATABASE_IPV6` | `EVENTS_DATABASE_IPV6` |
| All of the above as a URL | `DATABASE_URL` | `EVENTS_DATABASE_URL` |

Most specific wins: the database's own option, its own URL, the shared option, the shared URL. A shared setting never chooses the database name, so databases on one server stay separate databases. With nothing set, dev and test use localhost. Prod requires a host.

```bash
# All databases on one server
DATABASE_URL=ecto://app:secret@db.internal:5432/ignored

# Same, but events on its own server with its own user
DATABASE_URL=ecto://app:secret@db.internal:5432/ignored
EVENTS_DATABASE_HOST=events-db.internal
EVENTS_DATABASE_USER=events
EVENTS_DATABASE_PASSWORD=...
```

Moving a database to another server, or back, changes only these settings. No code or config file changes.

Each setting also has a line in `config/<env>/connections/databases.exs`: a shared `database` group (`DATABASE_*`) and one `<name>_database` group per database (`events_database: [host: ""]` is `EVENTS_DATABASE_HOST`), added by `add_db`. They are read as the app starts: a value written there wins over the env var, which wins over Infisical, and a blank one is left to them. With `APP_ENV=prod` only Infisical counts, so set them there; `mix infisical.add_local_keys` pushes the written values.

## References between databases

Databases are separate even when they share a server, and which ones share a server can change per deployment. So a table can't have a foreign key to a table in another database, and a query can't join across databases.

Store the other database's id in a plain column (e.g. `user_id :binary_id`, no `references`), and load the record through that database's context in the app. Check that it exists in the app, where a foreign key would have.

## Extensions

`-time_series` and `-vector` add a migration that enables the extension in that database only.

- TimescaleDB is optional: without it on the server, time series queries fall back to plain Postgres.
- pgvector is required: on a server without it the migration stops and says to install it or point the database at a server that has it (`<NAME>_DATABASE_HOST`).

When databases share a server, the server needs every extension any of them uses.
