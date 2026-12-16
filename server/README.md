# FixtureForge API

The Express API includes the generation engine in src/engine.ts. This is an independent Node 24 application. PostgreSQL is used for account data, project versions and history. There are no root workspace scripts.

## First run

Use a dedicated empty PostgreSQL database. From the server directory, install dependencies and create your local environment file.

```powershell
npm ci
Copy-Item .env.example .env
node -p "require('crypto').randomBytes(48).toString('hex')"
```

Set DATABASE_URL in .env to your PostgreSQL connection string. Set JWT_SECRET to the random output above. Keep the file private. The prepared local workspace already has a generated .env and migrated database. Do not overwrite these when restarting it.

```powershell
npm run build
npm run migrate
npm start
```

The API listens on 127.0.0.1 at PORT or 4100. Use npm run dev for development after generating Prisma Client. See the adjacent client README for the web application.

### Restarting this prepared Windows workspace

The local PostgreSQL 17 cluster is isolated in the ignored .pgdata directory and bound to loopback. Its files are local runtime state and should never be committed. Check whether it is already running, and only start it if it is stopped.

```powershell
pg_ctl -D .pgdata status
pg_ctl -D .pgdata -l postgres.log -o "-p 55438 -h 127.0.0.1" start
```

Start the server and client separately with npm start from each directory after a build. To stop the local database after stopping the apps use `pg_ctl -D .pgdata stop`.

## Design

- The API validates JSON with Zod. Passwords are salted and hashed with scrypt. Authentication uses an HTTP-only same-site cookie for seven days. Set NODE_ENV to production behind HTTPS to enable the secure flag. Sign-out clears the browser cookie.
- Every project lookup includes its owner. Schema changes use an expected revision number, an atomic increment and a nested immutable version insert. The latest 100 generation records link to their original versions. Deleting a project cascades through its versions and history.
- Generation takes a schema and a seed. A depth-first dependency sort finds cycles and visits each referenced parent before its children. Required primary keys are integer sequences. A reference samples an actual parent key. Self-references and cycles are rejected.
- A deterministic pseudo-random sequence is used for synthetic data only. Unique generators sample without replacement using a sparse shuffle. Availability checks conservatively assume every requested row could be non-null. Null probability is independent per row. Full names and other small dictionaries have finite domains.
- For the same ordered schema, seed and engine version, previews match full results. Coordinates do not affect the random stream. Preview computes the entire bounded dataset to preserve references and returns up to 20 rows per table. Generated data is not persisted.
- Editor limits are 150 tables, 128 columns per table, 10,000 rows, 80,000 cells, 2 MB of request JSON and 4 MB per output. The SQL importer accepts ten tables per import. PostgreSQL export runs in a transaction. Use an empty schema. CSV is raw data for import, one table per file. Treat user-configured text as untrusted when using a spreadsheet.

## HTTP interface

Import FixtureForge.postman_collection.json and set a private password variable before trying account routes. Requests with bodies use application/json. Endpoints are under /api.

| Method | Path | Input or effect |
|---|---|---|
| POST | /auth/register | name, email, password (8–128 characters) |
| POST | /auth/login | email, password |
| GET | /auth/me | Current user |
| POST | /auth/logout | Empty JSON object |
| GET | /types | Generator names and PostgreSQL types |
| GET, POST | /projects | List or create with name, optional description and tables |
| GET, PATCH, DELETE | /projects/:id | Read, update metadata or delete |
| POST | /projects/:id/duplicate | Copy latest schema |
| PUT | /projects/:id/schema | tables and expected revision |
| POST | /schema/validate | tables, returns generation order |
| POST | /generate/preview | seed and tables or projectId with revision |
| POST | /generate | Same as preview and records a run for a saved project |
| POST | /export | Same as generate plus format (json, csv or sql) and table for CSV |
| GET | /generations | Most recent saved runs |
| GET | /generations/:id | Saved schema and seed |

## Verification

### Import and programmatic generation

- POST /api/schema/import accepts a JSON object with a sql string up to 500,000 characters. The endpoint detects Prisma definitions and uses the Prisma schema WASM parser to read metadata. Both formats return tables and warnings. Prisma also returns counts for models, enums and views. No user SQL, generators or datasource connections are executed.
- Prisma import retains explicit scalar relations including alternate and multi-column targets. References resolve after scalar generation, so models can reference themselves. Circular dependencies between key values are rejected. SQL export applies these foreign keys after all inserts. Views become sample tables, implicit join tables are omitted, and fixture types can differ from native database types.
- Set FIXTURE_SCHEMA to the local path of the 100-model test schema before running server and client tests to include the attachment-specific regression tests. The input is not included in the repository.
- GET and POST /api/projects/:id/keys require the owner's session. POST takes a name and returns the token once. GET provides metadata and last use. DELETE /api/projects/:id/keys/:keyId revokes a key. Supply an empty JSON object with DELETE.
- POST /api/v1/generate takes Authorization Bearer authentication and JSON containing seed and an optional format. A key can only generate from the latest saved version of its own project. An optional revision rejects schema drift. JSON includes data, rows, duration and preview. SQL returns a PostgreSQL download. CSV requires a table name. Successful calls create history records.
- Only a SHA-256 digest and short display prefix of each random key are persisted. Do not embed keys in browser applications or commit them.

```bash
curl -X POST http://127.0.0.1:3000/api/v1/generate \
  -H "Authorization: Bearer $FIXTUREFORGE_KEY" \
  -H "Content-Type: application/json" \
  -d '{"seed":42,"format":"json"}'
```

Enum weights are a numeric array matching the deduplicated value list. Computed columns identify operands by column IDs in left and right, with op set to +, -, * or / and precision between zero and four. Undefined results become SQL NULL. SQL export materializes the generated values.

Use a dedicated test database with migrations applied. The API tests create unique users and remove them during teardown.

```powershell
npm test
npm run coverage
npm run benchmark
npm run benchmark -- --postgres
```

The last command requires psql and an isolated PostgreSQL database. It loads a transaction with 1,000 customers and 9,000 orders, checks the join count and rolls back. The benchmark measures engine execution in memory, excluding network and database time.

## Deployment

Use server as a separate Vercel project root. The serverless entry is api/index.ts and vercel.json routes /api requests to Express. Configure a production PostgreSQL DATABASE_URL, a unique JWT_SECRET and NODE_ENV=production. Apply migrations once using a direct database connection before sending traffic. Set the client SERVER_URL at build time. Use connection pooling for a serverless production database and verify platform request, response and runtime limits. Add deployment-level rate limits before opening public traffic. This workspace has been tested locally.
