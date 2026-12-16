# FixtureForge verification

Local run on Windows, Node 24.0.1 and PostgreSQL 17.5. The benchmark used seed 42, 1,000 customers and 9,000 orders. Each order references a generated customer. The dataset contains 49,000 cells.

| Measurement | Result |
| --- | ---: |
| Median generation time over 11 measured runs | 101.00 ms |
| Fastest run | 70.99 ms |
| Slowest run | 150.13 ms |
| Compact JSON | 813,862 bytes |
| PostgreSQL script | 458,397 bytes |
| Orders joined to customers after SQL import | 9,000 of 9,000 |

The benchmark warms up the engine once, times generation in memory and checks every result against the original dataset. It excludes HTTP, download, serialization, database and rendering times. PostgreSQL validation replaces the final commit with a join count and rollback. Results apply to this workload and machine.

Run `npm run benchmark -- --postgres` from server to reproduce. Without psql, use `npm run benchmark` for the in-memory portion.

Fourteen server tests passed. The engine module recorded 99.32% line coverage and 97.51% branch coverage. Six Chrome browser tests passed against the production Next.js build, including SQL import, undo and redo, weighted enums, computed values, key creation and revocation, a mobile viewport, account persistence, relational generation, templates, validation and downloads.
