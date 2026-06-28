# DynamoDB Client API — a tiny NestJS build-along

A small **NestJS** REST API over a **real DynamoDB on-demand table**, with one
endpoint per client-API operation and `ReturnConsumedCapacity` logged on
**every** call. It's the companion app for the *DynamoDB Client API* video — the
animations in the video return the same records this app does, so you can follow
along call by call.

Every request prints a narrated line with the real consumed capacity:

```
▶ GetItem (eventual)  USER#alice / POST#2024-06-01T15:45:00Z
  ↳ 6.41ms · 0.5 capacity unit(s) · ConsumedCapacity: {"TableName":"social-feed","CapacityUnits":0.5}
```

The same number also rides in the JSON response under `_meta`, so it's visible
in your HTTP client too.

> **SDK note:** uses AWS SDK v3 `DynamoDBDocumentClient`, so handlers pass and
> receive plain JS objects (no `{ "S": ... }` / `{ "N": ... }` wrapping).
> Credentials come from the standard AWS chain (`aws configure`, env vars, or SSO).

---

## Operations → endpoints

Every operation in scope maps to one route. Capacity figures are what the small
seed produces; the **real** number prints on every call and rides in `_meta`.

| Operation | Route | ~Capacity |
| --- | --- | --- |
| **GetItem** (post) | `GET /users/:id/posts/:ts` &nbsp;(`?consistent=true`) | 0.5 RCU eventual · 1 RCU strong |
| **GetItem** (profile) | `GET /users/:id` | 0.5 / 1 RCU |
| **PutItem** | `PUT /users/:id/posts/:ts` &nbsp;(`?guard=true`) | 1 WCU |
| **Query** (feed · pagination · ordering) | `GET /users/:id/feed` &nbsp;(`?limit` `?cursor` `?order`) | ~0.5 RCU |
| **Scan** | `GET /posts` | ~0.5 RCU (grows with the table) |
| **BatchGetItem** | `POST /posts/batch-get` | ~1.5 RCU |
| **BatchWriteItem** | `POST /posts/batch-write` | 3 WCU |
| **TransactGetItems** | `POST /posts/transact-get` | 4 RCU (2 items × 2) |
| **TransactWriteItems** | `POST /posts/transact-write` | 4 WCU (2 items × 2) |

---

## The carried example

Single table, `PK` = `USER#<id>`, `SK` = `PROFILE | POST#<ISO-8601 timestamp>`.
No GSI. 20 seed items: 3 profiles + 17 posts (alice 12, bob 3, carol 2).

| PK | SK | attrs |
| --- | --- | --- |
| `USER#alice` | `PROFILE` | username, displayName, postCount **12**, joinedAt |
| `USER#alice` | `POST#2024-06-01T15:45:00Z` | postId `a3`, body, likes 41 |
| `USER#alice` | `POST#2024-06-03T12:00:00Z` | postId `a11`, body, likes 33 |
| … | … | … |

Full literal set: [`app/src/data/seed-data.ts`](app/src/data/seed-data.ts).

---

## Prerequisites

- **Node.js 18+** and npm.
- An **AWS account** with credentials available to the SDK (`aws configure`, exported
  `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY`, or an SSO session) that can read and
  write the table.
- A **DynamoDB table** named `social-feed` (you create it in step 1 below).
- *(optional)* the AWS CLI, handy for checking the table.

---

## 1. Create the table (AWS Console)

1. **DynamoDB** → **Tables** → **Create table**.
2. **Table name:** `social-feed`
3. **Partition key:** `PK` — type **String**
4. **Sort key:** `SK` — type **String**
5. **Table settings:** choose **Customize settings**.
6. **Read/write capacity settings → Capacity mode:** **On-demand**.
7. Leave everything else default (no secondary indexes). **Create table.**
8. Make sure you create it in the region you'll run against (default `us-east-1`).

No GSI, no encryption changes, nothing else. The whole point here is the client
API, not the table design.

## 2. Configure + install

```bash
cd app
cp .env.example .env          # edit AWS_REGION / TABLE_NAME / PORT if needed
npm install
```

Make sure your AWS credentials are available (`aws configure`, exported keys, or
an SSO session) and can read/write the `social-feed` table.

## 3. Seed + run

```bash
# load the 20 records (idempotent: clears then writes — run any time to reset)
AWS_REGION=us-east-1 TABLE_NAME=social-feed npm run seed

# start the API on :3000
AWS_REGION=us-east-1 TABLE_NAME=social-feed npm start
```

The boot line confirms the region and table; every call below then logs its real
`ConsumedCapacity` in that terminal. There's also `npm run typecheck`.

---

## The operations (curl)

Run these against the API and watch the `npm start` console output.

```bash
# --- Single item: GetItem / PutItem -------------------------------------
# GetItem — eventual (0.5 RCU), then strong (1 RCU)
curl "localhost:3000/users/alice/posts/2024-06-01T15:45:00Z"
curl "localhost:3000/users/alice/posts/2024-06-01T15:45:00Z?consistent=true"

# PutItem — create a new post (1 WCU)
curl -X PUT "localhost:3000/users/alice/posts/2024-06-03T20:00:00Z" \
  -H 'content-type: application/json' \
  -d '{"postId":"a13","body":"Demo post from the build-along.","likes":0}'

# PutItem — guarded overwrite refuses (409, attribute_not_exists)
curl -X PUT "localhost:3000/users/alice/posts/2024-06-03T20:00:00Z?guard=true" \
  -H 'content-type: application/json' \
  -d '{"postId":"a13","body":"second write","likes":0}'

# --- Batch (non-atomic): BatchGetItem / BatchWriteItem ------------------
# BatchGetItem — three keys across partitions (~1.5 RCU)
curl -X POST localhost:3000/posts/batch-get \
  -H 'content-type: application/json' \
  -d '{"keys":[{"userId":"alice","ts":"2024-06-01T09:00:00Z"},{"userId":"bob","ts":"2024-06-02T09:00:00Z"},{"userId":"carol","ts":"2024-06-02T16:45:00Z"}]}'

# BatchWriteItem — three new bob posts (3 WCU). Note: bob's postCount stays 3,
# because batch is non-atomic and can't maintain the counter.
curl -X POST localhost:3000/posts/batch-write \
  -H 'content-type: application/json' \
  -d '{"puts":[{"userId":"bob","ts":"2024-06-04T09:00:00Z","postId":"b4","body":"Batch one.","likes":0},{"userId":"bob","ts":"2024-06-04T10:00:00Z","postId":"b5","body":"Batch two.","likes":0},{"userId":"bob","ts":"2024-06-04T11:00:00Z","postId":"b6","body":"Batch three.","likes":0}]}'

# --- Query: pagination + ordering --------------------------------------
# Query alice's feed (12 items, ~0.5 RCU), oldest first (ScanIndexForward default)
curl "localhost:3000/users/alice/feed"
# newest first
curl "localhost:3000/users/alice/feed?order=desc"
# pagination: 5 at a time. Copy nextCursor from each response into the next call.
curl "localhost:3000/users/alice/feed?limit=5"
curl "localhost:3000/users/alice/feed?limit=5&cursor=PASTE_nextCursor_HERE"
curl "localhost:3000/users/alice/feed?limit=5&cursor=PASTE_nextCursor_HERE"

# --- Scan: the cost contrast -------------------------------------------
# Scan the whole table (20 items, ~0.5 RCU here — the ratio vs Query grows with size)
curl "localhost:3000/posts"

# --- Transactional (atomic): TransactGetItems / TransactWriteItems -----
# TransactGetItems — a post AND its author, atomically (4 RCU = 2 items x 2 RCU)
curl -X POST localhost:3000/posts/transact-get \
  -H 'content-type: application/json' \
  -d '{"items":[{"userId":"alice","ts":"2024-06-03T12:00:00Z"},{"userId":"alice","profile":true}]}'

# TransactWriteItems — new post + postCount++ (4 WCU = 2 items x 2 WCU). All-or-nothing.
curl -X POST localhost:3000/posts/transact-write \
  -H 'content-type: application/json' \
  -d '{"post":{"userId":"alice","ts":"2024-06-03T22:00:00Z","postId":"a-tx","body":"Posted inside a transaction.","likes":0}}'

# Run the same transact-write again WITHOUT re-seeding -> 409, whole thing rolls
# back (TransactionCanceledException, ConditionalCheckFailed on the guarded Put).
```

> `postCount` after a successful `transact-write` is **13**; after a plain
> `PutItem` it stays **12** (the counter only moves inside the transaction).
> Run `npm run seed` again to reset to the starting state.

---

## Project layout

```
.
├─ README.md
└─ app/
   ├─ .env.example
   ├─ package.json
   ├─ tsconfig.json
   └─ src/
      ├─ main.ts                  # bootstrap, port, narrated boot line
      ├─ app.module.ts
      ├─ dynamo/
      │  ├─ dynamo.service.ts      # the one DocumentClient
      │  └─ narrate.ts             # consumed-capacity logging + _meta
      ├─ posts/
      │  ├─ posts.controller.ts    # RESTful routes, one per operation
      │  ├─ posts.module.ts
      │  └─ posts.service.ts       # the actual DynamoDB calls
      ├─ data/
      │  └─ seed-data.ts           # the exact 20 records
      └─ seed.ts                   # clear + reload (npm run seed)
```
