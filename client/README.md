# FixtureForge

FixtureForge generates repeatable relational test data. The two directories are independent npm applications. The Next.js App Router client proxies /api requests to the Express service so the browser uses one origin. There is no root install step.

## Run locally

Use Node 24 and PostgreSQL. Set up the server first using the README in the adjacent server directory.

```powershell
cd client
npm ci
npm run dev
```

Visit http://localhost:3000. For production mode run `npm run build` and then `npm start`. The launcher resolves the physical working directory before calling Next to support Windows junctions. Set SERVER_URL before building when the API is on a different host. The default is http://127.0.0.1:4100.

## Walkthrough

1. Click **Try playground** for the e-commerce schema or choose a template. New project opens a single editable table.
2. Drag table headers to arrange the canvas. Drag blank space to pan. Use the fit button to see the whole schema. On mobile, use Tables and Settings to access the side panels.
3. Click a column to configure its generator. Select Reference and choose a parent table to connect a foreign key to its primary key. Each table starts with a required sequence primary key.
4. Set the row counts and seed. Preview displays up to 20 rows per table. Generate data shows the paginated result. SQL and JSON export the entire schema. CSV exports the selected table.
5. Sign in to save. After the first save, valid edits autosave. A saved generation records the exact schema version and seed. History opens an independent copy to protect the original. Deleting a project removes its history.

## Architecture

### Editor tools

Select a table and open **Connections** in its settings to see both incoming and outgoing links. Hover over an entry to highlight its path. Click it to jump to the other endpoint. Solid arrows point from a foreign key to its target column. Dashed lines connect implicit Prisma many-to-many lists at their table headers. These lines only appear for schemas imported after support for the virtual fields was added. Import the original file in a new project to recover these links without overwriting existing changes.

Use **Import SQL / Prisma** in the editor. Paste definitions or select a .prisma, .sql or .txt file. Review the detected columns and warnings, then apply the import. This replaces the canvas and autosaves on a saved project. Use Undo immediately to restore the previous canvas. For a separate copy, start with New project.

Prisma imports support mapped names, enums, lists, JSON, composite keys and explicit foreign keys. The parser reads metadata without running generators or connecting to the source database. Views become sample tables. Virtual fields and implicit many-to-many join tables are omitted. The exported schema uses fixture types and does not recreate indexes, view definitions, database defaults or every native type. Large inputs start with smaller row counts. Use **Find table** to jump to a model on the canvas and the table selector to switch previews.

SQL import targets common PostgreSQL and MySQL CREATE TABLE definitions with one integer or UUID primary key per table. Composite keys, cyclic relationships, custom types and full dumps remain outside the SQL parser's supported subset. Nullable columns start with a 10% null probability.

Undo and redo retain up to 80 edits within the editor, including moves, seed changes and imports. Use Ctrl or Command with Z, Shift+Z or Y. A new edit clears the redo stack.

Choose Enum, enter distinct comma-separated values and enable Weighted distribution. Enter percentages totaling 100. Each row is sampled independently, so the final counts can vary. Changing the enum values resets weights. For a computed field, choose Computed, two numeric columns and an arithmetic operation. Missing inputs or a zero divisor produce NULL. Computed fields may depend on other computed fields without creating a cycle.

Save a project, then select API keys. Give each integration its own name and copy the token immediately. Revoke unused keys from the same panel. The example uses a server-side environment variable.

- The editor stores its document in Redux Toolkit. TanStack Query manages account, project, history and generator metadata.
- The visualization uses pointer events and native SVG paths. Coordinates are stored with each schema version.
- The server owns all validation and generation. Exports use the same engine and seed as previews. Guest work is held in browser memory and sent for processing, without project persistence.
- The workspace is designed for independent accounts. Each project is private to its owner.

## Browser tests

Run both apps in local mode with an isolated test database, then run `npm test` in client. Playwright uses installed Chrome by default. Set TEST_BROWSER to chromium to use Playwright Chromium and TEST_URL to change the base URL. Browser tests create temporary test accounts and exercise desktop and mobile flows.

## Deployment

Use client as a Next.js project root. Set SERVER_URL to the HTTPS origin of the deployed server without a trailing slash. Rebuild the client after changing it. Keep database credentials and JWT_SECRET exclusively on the server. Test account persistence and all three downloads on the deployed origin.
