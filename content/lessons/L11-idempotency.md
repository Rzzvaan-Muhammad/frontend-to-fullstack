---
id: L11
title: "Idempotency keys"
tier: 2
tierName: Transactions and concurrency
minutes: 150
practice: practice-nest/src/payments
check: npm run l11:check
remember: "The client sends a key with every retry; the server claims it with INSERT \u2026 ON CONFLICT DO NOTHING on a unique index, does the work once, saves the response and replays it for repeats."
---


## The picture first

The payment page freezes, so the customer presses "Pay" again. Your server gets two identical requests. Without care, you charge twice.
The fix is a **receipt number** the browser sends with every retry (the **idempotency key**). Before charging, the server claims that number.
But "claim" must mean **grab it in one step**: insert the key into a table where it must be unique. If you first *look* ("have I seen k1?") and then write, two retries can both look at the same moment, both see "no", and both charge.

Click through it:

:::timeline

## Definition (for interviews)

An idempotency key is a unique id the client creates once per intended operation and sends with every retry of it; the server stores the result under that key, so the side effect (the charge) happens at most once and repeats get the stored response back.

**Picture:** a bank counter that gives you a token number. If you come back with the same token, the cashier doesn't pay again: she looks up the token and shows you the same receipt. The token is the key; the receipt box is the `idempotency_keys` table.

**Why it's needed:** a request times out. The client can't tell whether the server never got it, or charged and then the answer got lost. The only safe thing for the client is to retry, so the server must make the retry harmless.

## Measured (5 requests at the same moment, scratch DB)

| Approach | Responses | Charges made |
| --- | --- | --- |
| A · No key, client retries 3 times | 201, 201, 201 | 3 |
| B · App checks the key with SELECT, then charges, then saves the key | 201 × 5 | 5 (all 5 SELECTs saw "no key") |
| C · Claim the key first with `INSERT … ON CONFLICT DO NOTHING` (UNIQUE), separate statements | 201, 409 × 4; later retry → replay | 1 |
| C after a crash between claim and charge | retry → 409 forever (key stuck in "processing") | 0 |
| E · Claim + charge + save response in **one transaction** | 201, then 4 × replay (they waited ~300 ms on the unique key) | 1 |
| E after a crash mid-way | ROLLBACK removes the claim too; retry → 201 | 1 |

## Mechanism

1. The client makes a key once per action (a UUID), e.g. when the user taps "Pay", and sends `Idempotency-Key: 7f3c…` on the first try *and* on every retry.
2. The server **claims** the key: `INSERT … ON CONFLICT (user_id, key) DO NOTHING RETURNING key`. A UNIQUE index decides the winner (L5): an app-side SELECT can't, because both requests read "not there" before either inserts (B: 5 charges).
3. **Got a row back** → you are first: charge, then save the status code and body under the key.
4. **Got nothing back** → the key exists: if its saved request hash differs → 422 (key reused for a different request); if it's finished → return the saved response; if it's still processing → 409 "try again".
5. If the claim, the charge and the saved response are in **one transaction**, a second request's INSERT waits on the first one's uncommitted key (writer vs writer, L10), then sees it and replays. A crash rolls everything back, so there's no stuck key.

**Remember in one line.** Same key = same answer, and the UNIQUE index, not your `if`, decides who goes first.

## The SQL

```
CREATE TABLE idempotency_keys (
  user_id      int         NOT NULL,
  key          text        NOT NULL,
  request_hash text        NOT NULL,          -- sha256 of the body: same key + other body = 422
  status_code  int,                           -- NULL while processing
  response     jsonb,
  created_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, key)                  -- the guard (scope keys per user)
);

BEGIN;
INSERT INTO idempotency_keys (user_id, key, request_hash)
VALUES (42, '7f3c…', 'ab12…')
ON CONFLICT (user_id, key) DO NOTHING
RETURNING key;                                -- 1 row = you're first, 0 rows = repeat
INSERT INTO charges (user_id, amount) VALUES (42, 500) RETURNING id;
UPDATE idempotency_keys SET status_code = 201, response = '{"chargeId": 9, "amount": 500}'
WHERE user_id = 42 AND key = '7f3c…';
COMMIT;

DELETE FROM idempotency_keys WHERE created_at < now() - interval '24 hours';   -- expiry job
```

NestJS (bug → fix)

```
// BUG: a retry after a timeout charges again
@Post('charge')
charge(@Body() dto: ChargeDto) { return this.payments.charge(dto); }

// FIX: claim the key inside the same transaction as the charge
@Post('charge')
async charge(@Headers('idempotency-key') key: string, @Body() dto: ChargeDto,
             @Res({ passthrough: true }) res: Response) {
  if (!key) throw new BadRequestException('Idempotency-Key header required');
  const r = await this.payments.chargeOnce(dto.userId, key, dto);
  res.status(r.status);
  return r.body;
}

chargeOnce(userId: number, key: string, dto: ChargeDto) {
  const hash = createHash('sha256').update(JSON.stringify(dto)).digest('hex');
  return this.ds.transaction(async (m) => {
    const claimed = await m.query(
      `INSERT INTO idempotency_keys (user_id, key, request_hash) VALUES ($1, $2, $3)
       ON CONFLICT (user_id, key) DO NOTHING RETURNING key`, [userId, key, hash]);
    if (claimed.length === 0) {                       // a repeat
      const [row] = await m.query(
        `SELECT request_hash, status_code, response FROM idempotency_keys
         WHERE user_id = $1 AND key = $2`, [userId, key]);
      if (row.request_hash !== hash) throw new UnprocessableEntityException('key reused');
      return { status: row.status_code, body: row.response };
    }
    const [c] = await m.query(
      `INSERT INTO charges (user_id, amount) VALUES ($1, $2) RETURNING id, amount`,
      [userId, dto.amount]);
    const body = { chargeId: c.id, amount: Number(c.amount) };
    await m.query(`UPDATE idempotency_keys SET status_code = 201, response = $3
                   WHERE user_id = $1 AND key = $2`, [userId, key, body]);
    return { status: 201, body };
  });
}
```

FastAPI (optional)

```
# same idea with SQLAlchemy 2.0
from sqlalchemy.dialects.postgresql import insert

async with session.begin():
    claimed = (await session.execute(
        insert(IdemKey)
        .values(user_id=uid, key=key, request_hash=h)
        .on_conflict_do_nothing(
            index_elements=["user_id", "key"])
        .returning(IdemKey.key)
    )).first()
    if claimed is None:
        row = await session.get(IdemKey, (uid, key))
        if row.request_hash != h:
            raise HTTPException(422)
        return JSONResponse(row.response,
                            status_code=row.status_code)
    charge = Charge(user_id=uid, amount=amount)
    session.add(charge); await session.flush()
    body = {"chargeId": charge.id, "amount": amount}
    await session.execute(update(IdemKey)
        .where(IdemKey.user_id == uid, IdemKey.key == key)
        .values(status_code=201, response=body))
return JSONResponse(body, status_code=201)
```

## Which fix when

| Approach | Safe under a race? | Crash in the middle | Use when |
| --- | --- | --- | --- |
| SELECT key, then charge, then save key | No (5 charges) | — | Never |
| Claim + charge + response in one DB transaction | Yes, repeats wait then replay | Rolls back, retry works | The side effect is a row in *your* database |
| Claim as "processing" (own commit) → call the outside API → save result | Yes, repeats get 409 | Key stuck → needs `locked_until` expiry and a recovery step | The side effect is outside (Stripe, SMS, email) |

## Gotchas

- **The client makes the key once per action, not per try.** A new key on each retry protects nothing.
- **Don't hold a DB transaction open across an outside HTTP call** (Stripe can take seconds): that is the L10 "idle in transaction" problem. Claim the key as processing, commit, call, then save the result.
- **Pass a key downstream too:** Stripe accepts its own `Idempotency-Key` header, so a retried call to Stripe doesn't double charge either.
- **Hash the request body.** Same key with a different amount is a client bug: answer 422, don't replay a different charge.
- **Scope keys per user** (`PRIMARY KEY (user_id, key)`), so one user can't read another's saved response by guessing a key.
- **Decide what to store.** Store 2xx and final 4xx answers; don't store a 500 or a crash, so the retry can run again.
- **Expire keys** (Stripe keeps them 24 h) with a cleanup job, or the table grows forever.
- **TypeORM:** `m.query()` with `RETURNING` gives an array of rows; 0 rows means the key already exists. Numbers from `bigint` come back as strings (L4).

**Say it in an interview:** "Clients can't tell a lost request from a lost response, so payment endpoints take an Idempotency-Key. We claim it with an INSERT on a unique (user, key) index, inside the same transaction as the charge, and store the response. A repeat either waits on the uncommitted key and then replays the stored response, or gets 422 if the body changed. For outside calls like Stripe we mark the key processing, commit, call with Stripe's own key, then save the result, with an expiry so a crash can't leave a key stuck."

#### Measured while building it (wrong versions, so you know what each FAIL means)

- **SELECT first, inside one transaction → still 5 charges.** A SELECT takes no lock, so all 5 transactions see "no key". The transaction alone doesn't guard anything; the UNIQUE key does.
- **Stripe call inside the transaction** → 1 session "idle in transaction" during the 1 s call (L10).
- **Claim with `DO NOTHING` and no lease** → after a crash the key stays "processing": 409 forever.
- **New downstream key on each retry** → after a crash, Stripe charged twice.
- **`jsonb` doesn't keep key order:** save `{"chargeId", "amount"}`, get back `{"amount", "chargeId"}`. Same values, different text.

Answer each one in your own words first, then open the model answer.

## Practice

Your code goes in two places:
- a **new migration** for the `idempotency_keys` table (step 2)
- `practice-nest/src/payments/payments.service.ts`: `chargeOnce()` (steps 3–4) and, optionally, `chargeViaStripe()` (step 5)

The check script uses user ids 9101–9106 and deletes their charges and keys at the start and at the end.

Type the code yourself (no autocomplete), and be able to say what each line does.

### Run it

```bash
cd practice-nest
npm run migration:run    # once: creates the given "charges" table
npm run start:dev        # terminal 1
npm run l11:check        # terminal 2: after every change
```

Try one charge by hand:
```bash
curl -i -X POST localhost:3040/payments/charge-buggy \
  -H 'Content-Type: application/json' -H 'Idempotency-Key: k1' \
  -d '{"userId": 7, "amount": 500}'
```

---

### Step 1: see the race (no code)
Read `chargeBuggy()`: it does **SELECT the key → charge → remember the key**.
The 🐞 line in `l11:check` fires **5 requests with the same key at the same moment**:

| Moment | Request 1 | Requests 2–5 | Key saved yet? |
|---|---|---|---|
| all 5 run the SELECT | sees nothing | see nothing | no |
| all 5 charge | charges | charge | no |
| **total** | | | **5 charges** |

A 6th request sent *after* they finish is caught. So the check works one-after-another, but **not at the same moment**.

**Write down:** why does a SELECT check fail at the same moment?

### Step 2: the migration (your code)
```bash
npm run migration:create src/migrations/AddIdempotencyKeys
```
In `up()`, create the table (and `DROP TABLE` in `down()`):

| column | type | why |
|---|---|---|
| `user_id` | int NOT NULL | keys are per user |
| `key` | text NOT NULL | the Idempotency-Key header |
| `request_hash` | text NOT NULL | same key + different body → 422 |
| `status_code` | int (nullable) | NULL = still processing |
| `response` | jsonb | the body to replay |
| `locked_until` | timestamptz (nullable) | only for optional step 5 |
| `created_at` | timestamptz NOT NULL DEFAULT now() | for an expiry job |

…plus **`PRIMARY KEY (user_id, key)`**. **That constraint is the guard**, the thing that makes step 3 safe.
Keep it transactional (no `transaction = false`), use `await` on every `query`, then `npm run migration:run`.

### Step 3: `chargeOnce()`: charge at most once (your code)
The plan is in the comment above the method. In short, inside **one** `this.ds.transaction(async (m) => { … })`:
1. **Claim:** `INSERT … ON CONFLICT (user_id, key) DO NOTHING RETURNING key`
2. **1 row back** → you're first: insert the charge, `UPDATE` the key with `status_code = 201` and the `response`, return it
3. **0 rows back** → a repeat: `SELECT` the saved row and return `{ status: row.status_code, body: row.response }`

Target: 5 at once → **1 charge**, every answer has the same body, and a later retry gets the same body.

⚠️ **Already measured:** doing `SELECT` first *inside* a transaction still gives **5 charges**. A SELECT takes no lock,
so all 5 transactions see "no key". Only the UNIQUE insert can pick one winner.

### Step 4: bad requests (your code, same method)
- No `Idempotency-Key` header → `BadRequestException` → **400**, and no charge
- Same key, different body (500 then 900) → compare `request_hash` → `UnprocessableEntityException` → **422**

### Step 5 (optional): the money is outside your database
`chargeViaStripe()` uses `FakeStripe` (in `fake-stripe.ts`): each call takes 1 s, and it accepts its own idempotency key.
**Don't** hold a transaction open across that call (L10), and remember a ROLLBACK can't undo it.
The plan is in the comment above the method: claim with a **lease** (`locked_until`) → **commit** → call Stripe **with a key** → save.
The check also crashes on purpose after Stripe (`?crash=true`) and expects:
retry at once → **409**, retry after the lease → **201**, and Stripe charged only **once**.

Done = `3/3 steps passing (2, 3, 4). L11 practice done 🎉`

---

### What a FAIL usually means

| Message | Mechanism |
|---|---|
| `5 charge(s) (want 1)` | the key is checked with SELECT, or claimed **after** charging. Claim first with the UNIQUE insert |
| `every 201 has the SAME body ✗` | repeats build a new body instead of returning the saved `response` |
| `saved in idempotency_keys ✗` | the `UPDATE … status_code = 201, response = …` is missing, or ran on `this.ds` outside the transaction |
| `another user with the SAME key ✗` | the unique key is on `key` alone: it has to be `(user_id, key)` |
| `HTTP 201, 201 (want 201, 422)` | no `request_hash` comparison before replaying |
| step 5: `idle in transaction: 1` | the Stripe call is inside a DB transaction |
| step 5: `after the lease expires → 409` | the key is stuck: the claim must be able to take over an expired `locked_until` |
| step 5: `Stripe took money 2 times` | a new downstream key on each retry: pass the **same** key to Stripe |

**A gotcha found while building this:** `jsonb` doesn't keep key order. You save `{"chargeId": 12, "amount": 500}`
and get back `{"amount": 500, "chargeId": 12}`. The values are the same, so the check compares values, not text.

## Check questions

**Q1.** A mobile app sends `POST /charge` for 500. The server charges and commits, but the response is lost (timeout). The user taps Retry. What happens without an idempotency key, and what happens step by step with one?

**Q2.** The code does: SELECT the key → if not found, charge → INSERT the key. Five requests with the same key arrive at the same moment and five charges are made. Why, and what fixes it?

**Q3.** The charge calls Stripe, which can take 2 seconds. Why shouldn't you put the key claim, the Stripe call and saving the result in one DB transaction? What do you do instead, and what happens if the server crashes after claiming the key?

Answers and marking guide: [answers/L11](../answers/L11-idempotency.md).
