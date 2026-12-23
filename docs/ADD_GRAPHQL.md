# GraphQL server (add_graphql)

```bash
immutable -add_graphql                   # the schemas the main web app uses
immutable -add_graphql web partner 4010  # one server for two APIs, on port 4010
immutable -add_graphql billing           # later: adds an API to the same server
```

Adds `apps/<app>_graphql` (component `graphql`, namespace `GraphqlWeb`), which serves `POST /graphql` with
[ImmQL](https://github.com/Macioa/imm_ql). It is an `add_api` app, so it runs with the others or is released alone:

```bash
immutable -release prod graphql          # alone
immutable -release prod web,graphql      # with the web app
```

## After running

Fill the two lists in `lib/<app>_graphql/graphql.ex`. Both start blank, which exposes every schema the APIs use.

| Provided | Meaning |
|---|---|
| Only a whitelist | All other schemas are blacklisted |
| Only a blacklist | All other schemas are whitelisted |
| Both | A whitelist with exceptions |
| Neither | Every schema the APIs use is exposed |

Then check `GraphqlWeb.GraphQL.list()`, the exposed tables and fields. Commit `priv/graphql_schemas.exs`, which
ImmQL writes at compile: the schemas it found, and what a release alone is built from.

## Access

With auth, requests need a sign-in and `lib/<app>_graphql/graphql/auth.ex` holds one rule per schema, copied from the
`@auth` of its REST controller:

| REST controller | GraphQL |
|---|---|
| `:user` or `:public` | Any signed-in user |
| `access: [:reports]` | A user with the tag or group |
| `owner: [account: :current]` | The account in the access token |
| Anything else, or none (billing) | "Forbidden" until you write a rule |

Without auth, anyone can read. `-add_auth` adds the rules to a server made before it.

## What later commands do

| Command | Change |
|---|---|
| `-gen` for a covered API | The entity's access rule and database are added |
| `-add_graphql <api>` | The API's schemas, rules and databases are added |

Your lists and the rules you changed stay as they are. Set a rule to `false` to refuse a schema: one you delete
comes back when its entity is generated again.

Writes are off. `operations:` turns them on, and they follow the same rules as reads, so check those first.
