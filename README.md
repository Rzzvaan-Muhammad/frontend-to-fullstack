# Beyond the Frontend

**Live site: https://beyond-the-frontend.vercel.app**

**25 hands-on lessons that take a frontend developer to backend engineer.** Postgres, transactions and
concurrency, what the ORM really sends, API design, auth, caching, jobs, replicas and observability,
in NestJS + TypeORM (FastAPI + SQLAlchemy shown as an optional extra).

Every lesson follows the same loop: **read** one idea at a time → **reproduce the bug** in a real app →
**fix it** → **prove it** with a checker that runs against a real Postgres → **explain the mechanism**
in check questions graded with a marking guide.

The website runs the whole loop in the browser: lesson pages, a checker box that reads your terminal
output and explains every ❌, self-grading with marking guides, a "copy AI prompt" button for a second
opinion from any free AI, a dashboard with progress per tier, a planner, a revisit list and a lesson log.
Progress is stored in your browser; export/import moves it between devices. No account, no paid service.

| Tier | Lessons |
|---|---|
| 1 · Database fundamentals | L2 Indexes · L3 EXPLAIN ANALYZE · L4 Joins · L5 Constraints · L6 Pagination |
| 2 · Transactions and concurrency | L1 Lost update · L7 ACID · L8 Isolation · L9 Deadlocks · L10 MVCC · L11 Idempotency |
| 3 · How the ORM behaves underneath | L12 N+1 · L13 Unit of work · L14 Session lifecycle · L15 Pooling · L16 Safe migrations |
| 4 · Runtime and API design | L17 Event loop · L18 REST · L19 Auth · L20 SQL injection |
| 5 · Production concerns | L21 Caching · L22 Background jobs · L23 Testing on a real DB · L24 Read replicas · L25 Observability |

## Repository

```
content/        lessons, model answers + marking guides, guides (markdown; CC BY-NC 4.0)
practice-nest/  the practice app (NestJS + TypeORM): a buggy endpoint + TODO stubs + a checker per lesson
db/, docker-compose.yml   Postgres 16 on localhost:5433 (+ an optional read replica for L24)
web/            the website (Next.js, static export; deploys to Vercel)
```

Start here: [content/guides/01-getting-started.md](content/guides/01-getting-started.md) (or the Guides page on the site).
The lessons show the FastAPI + SQLAlchemy version of each fix as an optional extra to read; the practice app is NestJS.

Run the website locally:

```bash
cd web && npm install && npm run dev     # http://localhost:3000
```

## Licenses

Code: MIT (`LICENSE`). Lesson content: CC BY-NC 4.0 (`content/LICENSE.md`).
