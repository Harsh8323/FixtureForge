# FixtureForge

Build relational schemas, generate reproducible test data and export JSON, CSV or SQL.

- [Next.js client](client/README.md)
- [Express API and PostgreSQL setup](server/README.md)

## Local development

Install dependencies with `npm ci` in each directory. Configure the server environment and start PostgreSQL, then run `npm run migrate` and `npm run dev` in the server directory. Run `npm run dev` in the client directory. Open http://localhost:3000.

## Deployment

The two Vercel projects use the same repository. The API uses the server directory and the web app uses the client directory. Set SERVER_URL on the client to the API origin and APP_URL on the server to the public web origin. Use separate production credentials. Apply pending Prisma migrations to the production database before deploying schema changes. Never point preview deployments at the production database.
