---
id: getting-started
title: "Getting started"
order: 1
---

## What you need

- **Node 18+** (`node -v`), **Docker Desktop** (running), **git**, and an editor.
- About 2 GB of disk for Postgres and the seeded data.
- No account, no paid service. Everything runs on your laptop.

## Set up the practice app (once)

```bash
git clone https://github.com/Rzzvaan-Muhammad/frontend-to-fullstack.git
cd frontend-to-fullstack
docker compose up -d                 # Postgres 16 on localhost:5433, databases practice_nest + practice_fastapi
cd practice-nest
npm install
cp .env.example .env
npm run migration:run                # creates every table the lessons need
npm run seed:orders                  # 50,000 customers and 1,000,000 orders (~1 minute)
npm run start:dev                    # the app on http://localhost:3000
```

Leave `npm run start:dev` running in its own terminal: it prints every SQL statement the app sends. **Reading that log is half of every lesson.**

## The rhythm of one lesson

1. **Read** the lesson on this site, one idea at a time. Tick each section as you finish it.
2. **Practice** in `practice-nest/src/<lesson folder>/`. A `buggy` endpoint is ready; the `TODO` methods return HTTP 501 until you write them. The hints are in the comments above each TODO.
3. **Check** with the lesson's command, e.g. `npm run l7:check`. It runs your code against the real database and prints ✅ / ❌ / ⬜ per step and a line like `2/3 steps passing`.
4. **Paste** that output into the lesson page's checker box. It saves your progress and explains every ❌.
5. **Answer** the check questions in your own words, in the boxes on the page. Then reveal the model answer, tick the marking-guide points you really covered, and get a score.
6. **Stuck or unsure?** Press **Copy AI prompt** under a question: it copies your answer, the question and the marking guide, ready to paste into any free AI chat for a second opinion.

## When something breaks

| Problem | Fix |
|---|---|
| `ECONNREFUSED 127.0.0.1:5433` | Docker isn't running, or the container stopped: `docker compose up -d` |
| `Can't reach http://localhost:3000` from a check | start the app: `npm run start:dev` |
| `relation "…" does not exist` | a lesson's migration hasn't run: `npm run migration:run` |
| a check says `TODO` though you wrote code | the file still has the `TODO Lx` marker comment, or the app didn't restart (watch mode restarts on save; look for compile errors in its terminal) |
| everything is weird | reset the database: `docker compose down -v && docker compose up -d`, then migrate and seed again |
