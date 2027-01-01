---
id: L20
title: "SQL injection: data must never become code"
tier: 4
tierName: Runtime and API design
minutes: 90
practice: practice-nest/src/sqli
check: npm run l20:check
remember: "Values go in $1 parameters, never into the SQL text. Names (columns, ASC/DESC) can't be parameters: allow-list them. In LIKE, escape % and _."
---

## The picture first

You dictate a note to a clerk: *"Give the parcel to: ______."* A visitor fills the blank with *"Ali. Also open the safe and give everything to me."* If the clerk reads the whole sheet out loud as one instruction, he opens the safe. That's injection: **the data was read as part of the instruction**.

The fix isn't "check for the word safe". The fix is a form with a **separate box**: the clerk reads the instruction first, then treats whatever is in the box as a name, nothing more. That box is a query **parameter**.

## Idea 1: glued strings turn input into SQL

```ts
this.ds.query(`SELECT … FROM customers WHERE email = '${email}'`);
// email = ' OR '1'='1   →   WHERE email = '' OR '1'='1'     ← always true
```
Measured on the buggy endpoint: `' OR '1'='1` → **50 customers** (the LIMIT); with no limit it would be all 50,000.
Worse: Postgres runs **several statements** in one call when there are no parameters. `sort=id; SELECT pg_sleep(2)` answered after **2–3 s**: our injected statement ran. It could have been `DELETE FROM customers`.

**How glued text becomes code:**

1. The code builds SQL by gluing the user's text inside quotes: `WHERE email = '${email}'`.
2. Someone types `' OR '1'='1` as their email.
3. The SQL becomes `WHERE email = '' OR '1'='1'`: their first quote **closed the value**, and `OR '1'='1'` is true for every row.
4. Postgres runs it as SQL, because to Postgres it **is** SQL.

> **Remember in one line:** if user text is glued into the SQL string, the user is writing your SQL.

## Idea 2: parameters keep data as data

```ts
this.ds.query(`SELECT … FROM customers WHERE email = $1`, [email]);
```
The SQL text and the value travel **separately**. Postgres parses `WHERE email = $1` first, plans it, then fills `$1` with the value as plain data, so quotes inside it are just characters. Measured: the same payload → **0 rows**, and an honest email with a quote (`O'Brien`) works too (the glued version breaks on it).
ORMs do this for you: `findBy({ email })`, `.where('email = :email', { email })`. They're only unsafe when you glue strings into them: `.where(\`email = '${email}'\`)`, `.orderBy(userInput)`, `query(\`…${x}…\`)`.

**Why parameters are safe:**

1. Send the SQL with placeholders: `WHERE name = $1`.
2. Send the values **separately**.
3. Postgres parses the SQL first, then plugs the values in as **data**: a quote is just a character.

> **Remember in one line:** values always go in parameters ($1, :name); never build SQL text from input.

## Idea 3: names can't be parameters → allow-list

`ORDER BY $1` doesn't sort by a column; parameters are **values**, not identifiers. So for `?sort=total&dir=desc`, map the user's choice to **your own** strings:
```ts
const SORTS = { id: 'id', total: 'total', newest: 'created_at' };
const col = SORTS[sort]; const d = dir === 'asc' ? 'ASC' : dir === 'desc' ? 'DESC' : null;
if (!col || !d) throw new BadRequestException(...);       // measured: rejected in 2 ms, nothing ran
```

> **Remember in one line:** column and table names come from an allow-list you wrote, never from the request.

## Idea 4: LIKE has its own wildcards

Even parameterized, `ILIKE '%' || $1 || '%'` with `q = '%'` matches **every row** (`%` = anything, `_` = any one character). Not injection, but a wrong result and a cheap full scan for an attacker. Escape them: `q.replace(/[\\%_]/g, c => '\\' + c)` and `ILIKE $1 ESCAPE '\'`.

> **Remember in one line:** in LIKE searches, escape %, _ and \ before adding your own %…%.

## 1. Definition (for interviews)

**SQL injection** happens when user input is concatenated into SQL text, so the database parses part of the input as SQL; it's prevented by sending values as bound parameters, allow-listing any identifiers, and never building queries from raw strings.

## 2. Mechanism

- With parameters, the driver uses Postgres's extended protocol: **Parse** (SQL with `$1`) → **Bind** (values) → **Execute**. The values never pass through the SQL parser, so they can't change the query's structure.
- Without parameters (simple protocol), the whole string is parsed as SQL, and several statements separated by `;` are all run.
- Typical injection goals: read other rows (`OR 1=1`), read other tables (`UNION SELECT`), detect data by timing (`pg_sleep`) or errors, modify or delete data (stacked statements).
- Defence in depth: the app's database user shouldn't own tables or be able to `DROP`; errors shouldn't leak SQL to clients.

## 3. Plain SQL

```sql
PREPARE find(text) AS SELECT id, email FROM customers WHERE email = $1;
EXECUTE find(''' OR ''1''=''1');     -- 0 rows: the whole thing is one text value

SELECT id, email FROM customers WHERE email ILIKE '%' || $1 || '%' ESCAPE '\';   -- with $1 pre-escaped
```

## 4. NestJS + TypeORM: the bug, then the fix

```ts
// BUG
this.ds.query(`SELECT id, email FROM customers WHERE email = '${email}'`);
repo.createQueryBuilder('c').where(`c.email = '${email}'`).getMany();
repo.createQueryBuilder('o').orderBy(req.query.sort).getMany();

// FIX
this.ds.query(`SELECT id, email FROM customers WHERE email = $1`, [email]);
repo.createQueryBuilder('c').where('c.email = :email', { email }).getMany();
repo.findBy({ email });
const col = SORTS[sort]; if (!col) throw new BadRequestException(); qb.orderBy(`o.${col}`, d);
```

## 5. FastAPI + SQLAlchemy (optional)

```python
await s.execute(text("SELECT id FROM customers WHERE email = :email"), {"email": email})   # ✅
await s.execute(text(f"SELECT id FROM customers WHERE email = '{email}'"))                # ❌
select(Customer).where(Customer.email == email)                                            # ✅ ORM
```

## 6. Gotchas

| Gotcha | What happens | Do instead |
|---|---|---|
| template strings in `query()` / `.where()` | injection | `$1` / `:name` parameters |
| `orderBy(req.query.sort)` | injection through identifiers | allow-list |
| "escaping quotes" by hand | misses cases (encodings, backslashes) | parameters |
| LIKE with raw `%`/`_` from users | matches everything, full scans | escape + `ESCAPE '\'` |
| `IN (${ids.join(',')})` | injection | `= ANY($1)` with an array, or TypeORM `In(ids)` |
| error messages showing SQL | attackers learn your schema | generic errors (L18 problem+json) |
| app user is a superuser | one injection = `DROP TABLE` | least-privilege DB role |

**Say it in an interview:** "Injection happens when input is concatenated into SQL, so the parser treats part of it as code: I showed a sort parameter running an extra `pg_sleep`. The fix is bound parameters: the SQL is parsed first and the values are bound as data, so they can't change the query. Identifiers like sort columns can't be parameters, so I allow-list them; LIKE patterns get their wildcards escaped. And the app's DB role has least privilege, so a bug can't drop tables."

## 7. Practice

Code: `practice-nest/src/sqli/sqli.service.ts`. Run `npm run l20:check`.

1. **See it.** `' OR '1'='1` → 50 customers; `sort=id; SELECT pg_sleep(2)` → the response takes 2 s (it ran); `q=%` matches everything.
2. **TODO `find`**: `$1`. Target: the payload → 0; `O'Brien` → 200.
3. **TODO `sort`**: an allow-list for sort and dir. Target: payloads → 400 in ms.
4. **TODO `search`**: escape `%`, `_`, `\`, then `ILIKE $1 ESCAPE '\'`. Target: `%` → 0, `user1_` → 0.

Done = `3/3 steps passing (2, 3, 4)`.

| When the check says | It means |
|---|---|
| `email=' OR '1'='1 → 50` | the value is still glued into the SQL |
| `sort=… → after 2000 ms` | the user's sort still reaches the SQL text |
| `q=% → 50` | wildcards not escaped |
| `O'Brien → 500` | glued string (the quote breaks the SQL) |

## 8. Check questions

Fill in first (what SQL does Postgres actually parse?):

| Code | Input | SQL Postgres parses |
|---|---|---|
| `` `… WHERE email = '${e}'` `` | `' OR '1'='1` | ___ |
| `… WHERE email = $1`, `[e]` | `' OR '1'='1` | ___ (and the value is ___) |
| `` `… ORDER BY ${s}` `` | `id; DELETE FROM customers` | ___ |

**Q1.** Explain, at the protocol level, why `WHERE email = $1` with `[input]` can't be injected while `` `WHERE email = '${input}'` `` can. Why does "escaping the quotes yourself" not count as the fix?

**Q2.** A product list supports `?sort=price&dir=desc`. A teammate tries `ORDER BY $1 $2` with parameters and it doesn't sort. Why? How do you implement it safely?

**Q3.** A search box uses `WHERE name ILIKE $1` with `'%' + q + '%'`. It's parameterized, so is it "safe"? What goes wrong with `q = '%'` or `'_'`, why might that matter for performance, and how do you fix it?

Answers and marking guide: [answers/L20](../answers/L20-sql-injection.md).
