# FixtureForge

Generate repeatable test data for related tables. FixtureForge creates parent rows first, then uses their keys in child rows so every order points to a customer that exists.

**[Try the live playground](https://getfixtureforge.vercel.app/)** · [Run locally](#run-locally) · [API guide](server/README.md) · [Postman collection](server/FixtureForge.postman_collection.json)

![FixtureForge's visual editor showing customers, orders, products and order items linked by foreign keys](client/docs/schema-editor.jpg)

## Try a two-table example

Open the [playground](https://getfixtureforge.vercel.app/), choose **New project**, then **Import SQL / Prisma**. Paste the following SQL, review the detected relationship, and apply the import.

```sql
CREATE TABLE customers (
  id SERIAL PRIMARY KEY,
  email TEXT NOT NULL UNIQUE
);

CREATE TABLE orders (
  id SERIAL PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  total DECIMAL(10, 2) NOT NULL
);
```

Set **customers** to 3 rows, **orders** to 5 rows, and **Generation seed** to `42`. Select **Generate data** and compare the two tables. Every `orders.customer_id` matches a `customers.id`, and the same customer can place multiple orders.

Keep the same ordered schema, seed, and engine version to reproduce a dataset. Change the seed to exercise different cases. Moving a table on the canvas leaves the generated values unchanged.

## What you can do

| Task | How FixtureForge handles it |
| --- | --- |
| Design a schema | Drag tables onto the canvas, connect columns, import SQL or Prisma, start from a template, or draft a schema with Gemini. |
| Control the data | Set unique values, null probabilities, numeric ranges, weighted choices, and computed columns. |
| Validate relationships | Resolve dependencies before generation and flag invalid references or impossible uniqueness requirements. |
| Preview and export | Inspect up to 20 rows per table. Export the dataset as JSON or PostgreSQL statements, or download one table as CSV. |
| Work with a team | Save a versioned project, invite editors or viewers, and reopen earlier runs with their original schema and seed. |
| Automate test setup | Generate fixtures from a saved project using a revocable project API key. |

The playground works without an account. Saving projects, collaborating, and using project keys require a verified account. Generation history stores the schema version and seed so the rows can be recreated.

## Run locally

Use Node.js 24, npm, and a running PostgreSQL instance. Create an empty database named `fixtureforge` or use another dedicated development database. The client and server have separate npm scripts.

### 1. Start the API

```sh
git clone https://github.com/Harsh8323/FixtureForge.git
cd FixtureForge/server
npm ci
node -p "require('node:crypto').randomBytes(48).toString('hex')"
```

Copy [server/.env.example](server/.env.example) to `server/.env`. Set `DATABASE_URL` to your development database URL and paste the random value from the last command into `JWT_SECRET`.

For local email verification, add `LOCAL_MAILBOX=1` and leave both Mailjet API keys unset. When signing up, open the file shown on the verification screen to find your code.

```sh
npm run build
npm run migrate
npm run dev
```

The build generates Prisma Client. The API listens on `http://127.0.0.1:4100` by default.

### 2. Start the web app

In a second terminal, run these commands from the repository root.

```sh
cd client
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000). Next.js forwards requests under `/api` to the Express server.

### 3. Configure optional services

| Service | Server environment variables |
| --- | --- |
| Mailjet | Set `MJ_APIKEY_PUBLIC`, `MJ_APIKEY_PRIVATE`, and a verified `MAIL_FROM` address to send verification codes and invitations. Disable the local mailbox. |
| Gemini | Set `GEMINI_API_KEY` to enable server-managed schema generation. |

Keep credentials in the server environment. The visual editor, imports, and seeded generation work without either provider.

## Generate fixtures from a script

Save a project, open **API keys**, and create a key. Store it in the `FIXTUREFORGE_API_KEY` environment variable in your shell or CI secret store. The key identifies the project.

```sh
curl --fail-with-body https://getfixtureforge.vercel.app/api/v1/generate \
  -H "Authorization: Bearer $FIXTUREFORGE_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"seed":42,"format":"json"}'
```

The API uses the latest saved schema. Include a numeric `revision` in the request to reject a run if a teammate has changed that schema.

## Development and testing

| Directory | Stack | Checks |
| --- | --- | --- |
| [client](client/README.md) | Next.js, TypeScript, Redux Toolkit, TanStack Query, Tailwind CSS | `npm run build` and `npm test` (Playwright) |
| [server](server/README.md) | Node.js, Express, TypeScript, Prisma, PostgreSQL, Zod | `npm test` (Vitest and Supertest) and `npm run benchmark` |

Use a separate migrated database for tests. The browser suite expects both apps running, Chrome installed, and local email verification enabled. Run each command from its respective directory.

## Deployment

Deploy [client](client/) and [server](server/) as separate Vercel projects from this repository. Set `SERVER_URL` on the client to the API origin before building. Set `APP_URL` on the server to the public web origin for invitation links.

Configure a dedicated production database, a fresh signing secret, and Mailjet for verification. Run `npm run migrate` from the server directory against the intended database before deploying schema changes. Keep preview and test environments separate from production.
