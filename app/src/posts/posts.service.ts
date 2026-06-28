import {
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  BatchGetCommand,
  BatchWriteCommand,
  GetCommand,
  PutCommand,
  QueryCommand,
  ScanCommand,
  TransactGetCommand,
  TransactWriteCommand,
} from "@aws-sdk/lib-dynamodb";
import { DynamoService } from "../dynamo/dynamo.service";
import { meta, narrate } from "../dynamo/narrate";

const pk = (userId: string) => `USER#${userId}`;
const postSk = (ts: string) => `POST#${ts}`;
const PROFILE = "PROFILE";

// A key reference from a request body: a post (userId + ts) or a profile.
type KeyRef = { userId: string; ts?: string; profile?: boolean };
const keyOf = (k: KeyRef) => ({
  PK: pk(k.userId),
  SK: k.profile ? PROFILE : postSk(k.ts as string),
});

const encodeCursor = (key?: Record<string, unknown>) =>
  key ? Buffer.from(JSON.stringify(key)).toString("base64") : undefined;
const decodeCursor = (cursor?: string) =>
  cursor
    ? JSON.parse(Buffer.from(cursor, "base64").toString("utf8"))
    : undefined;

type PostBody = { postId: string; body: string; likes: number };

@Injectable()
export class PostsService {
  constructor(private readonly db: DynamoService) {}
  private get table() {
    return this.db.tableName;
  }
  private get doc() {
    return this.db.doc;
  }

  private async timed<T>(
    fn: () => Promise<T>,
  ): Promise<{ out: T; ms: number }> {
    const t0 = process.hrtime.bigint();
    const out = await fn();
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    return { out, ms };
  }

  // ---- Single item -------------------------------------------------------

  // GetItem. Eventual by default (0.5 RCU); ConsistentRead=true is strong (1 RCU).
  async getPost(userId: string, ts: string, consistent: boolean) {
    const label = `GetItem (${consistent ? "strong" : "eventual"})`;
    const { out, ms } = await this.timed(() =>
      this.doc.send(
        new GetCommand({
          TableName: this.table,
          Key: { PK: pk(userId), SK: postSk(ts) },
          ConsistentRead: consistent,
          ReturnConsumedCapacity: "TOTAL",
        }),
      ),
    );
    const m = meta(label, ms, out.ConsumedCapacity);
    narrate(label, `${pk(userId)} / ${postSk(ts)}`, m);
    if (!out.Item)
      throw new NotFoundException(`No item ${pk(userId)} / ${postSk(ts)}`);
    return { item: out.Item, _meta: m };
  }

  // GetItem on the PROFILE item (the post's author).
  async getProfile(userId: string, consistent: boolean) {
    const label = `GetItem (${consistent ? "strong" : "eventual"})`;
    const { out, ms } = await this.timed(() =>
      this.doc.send(
        new GetCommand({
          TableName: this.table,
          Key: { PK: pk(userId), SK: PROFILE },
          ConsistentRead: consistent,
          ReturnConsumedCapacity: "TOTAL",
        }),
      ),
    );
    const m = meta(label, ms, out.ConsumedCapacity);
    narrate(label, `${pk(userId)} / ${PROFILE}`, m);
    if (!out.Item) throw new NotFoundException(`No profile for ${userId}`);
    return { item: out.Item, _meta: m };
  }

  // PutItem. Overwrites the item at the key by default. guard=true adds
  // attribute_not_exists(SK) so it refuses to clobber an existing post.
  async putPost(userId: string, ts: string, attrs: PostBody, guard: boolean) {
    const Item = { PK: pk(userId), SK: postSk(ts), ...attrs };
    try {
      const { out, ms } = await this.timed(() =>
        this.doc.send(
          new PutCommand({
            TableName: this.table,
            Item,
            ConditionExpression: guard ? "attribute_not_exists(SK)" : undefined,
            ReturnConsumedCapacity: "TOTAL",
          }),
        ),
      );
      const m = meta("PutItem", ms, out.ConsumedCapacity);
      narrate(
        "PutItem",
        `${Item.PK} / ${Item.SK}${guard ? " (guarded)" : ""}`,
        m,
      );
      return { item: Item, _meta: m };
    } catch (err: any) {
      if (err?.name === "ConditionalCheckFailedException") {
        throw new ConflictException(
          `Post already exists at ${Item.PK} / ${Item.SK} (guard rejected the overwrite)`,
        );
      }
      throw err;
    }
  }

  // ---- Batch (non-atomic) ------------------------------------------------

  // BatchGetItem. Up to 100 keys / 16 MB. Partial success returns UnprocessedKeys.
  async batchGet(keys: KeyRef[], consistent: boolean) {
    const { out, ms } = await this.timed(() =>
      this.doc.send(
        new BatchGetCommand({
          RequestItems: {
            [this.table]: { Keys: keys.map(keyOf), ConsistentRead: consistent },
          },
          ReturnConsumedCapacity: "TOTAL",
        }),
      ),
    );
    const m = meta("BatchGetItem", ms, out.ConsumedCapacity);
    narrate("BatchGetItem", `${keys.length} key(s)`, m);
    return {
      items: out.Responses?.[this.table] ?? [],
      unprocessedKeys: out.UnprocessedKeys ?? {},
      _meta: m,
    };
  }

  // BatchWriteItem. Up to 25 put/delete requests / 16 MB. No conditions, no
  // updates. Partial success returns UnprocessedItems. NOT atomic.
  async batchWrite(puts: Array<KeyRef & PostBody>, deletes: KeyRef[]) {
    const requests = [
      ...puts.map((p) => ({
        PutRequest: {
          Item: {
            PK: pk(p.userId),
            SK: postSk(p.ts as string),
            postId: p.postId,
            body: p.body,
            likes: p.likes,
          },
        },
      })),
      ...deletes.map((d) => ({ DeleteRequest: { Key: keyOf(d) } })),
    ];
    const { out, ms } = await this.timed(() =>
      this.doc.send(
        new BatchWriteCommand({
          RequestItems: { [this.table]: requests },
          ReturnConsumedCapacity: "TOTAL",
        }),
      ),
    );
    const m = meta("BatchWriteItem", ms, out.ConsumedCapacity);
    narrate(
      "BatchWriteItem",
      `${puts.length} put(s), ${deletes.length} delete(s)`,
      m,
    );
    return { unprocessedItems: out.UnprocessedItems ?? {}, _meta: m };
  }

  // ---- Query + Scan ------------------------------------------------------

  // Query one user's feed. limit = items EVALUATED (not kept). order flips
  // ScanIndexForward (asc = oldest first, desc = newest first). cursor threads
  // LastEvaluatedKey -> ExclusiveStartKey.
  async queryFeed(
    userId: string,
    limit: number | undefined,
    cursor: string | undefined,
    order: "asc" | "desc",
  ) {
    const { out, ms } = await this.timed(() =>
      this.doc.send(
        new QueryCommand({
          TableName: this.table,
          KeyConditionExpression: "PK = :pk AND begins_with(SK, :p)",
          ExpressionAttributeValues: { ":pk": pk(userId), ":p": "POST#" },
          Limit: limit,
          ExclusiveStartKey: decodeCursor(cursor),
          ScanIndexForward: order === "asc",
          ReturnConsumedCapacity: "TOTAL",
        }),
      ),
    );
    const m = meta("Query", ms, out.ConsumedCapacity);
    narrate(
      "Query",
      `${pk(userId)} feed · limit=${limit ?? "none"} · order=${order}`,
      m,
    );
    return {
      items: out.Items ?? [],
      count: out.Count ?? 0,
      scannedCount: out.ScannedCount ?? 0,
      lastEvaluatedKey: out.LastEvaluatedKey ?? null,
      nextCursor: encodeCursor(out.LastEvaluatedKey) ?? null,
      _meta: m,
    };
  }

  // Scan the whole table. Reads every item and pays for all of them.
  async scanAll(limit: number | undefined, cursor: string | undefined) {
    const { out, ms } = await this.timed(() =>
      this.doc.send(
        new ScanCommand({
          TableName: this.table,
          Limit: limit,
          ExclusiveStartKey: decodeCursor(cursor),
          ReturnConsumedCapacity: "TOTAL",
        }),
      ),
    );
    const m = meta("Scan", ms, out.ConsumedCapacity);
    narrate("Scan", `whole table · limit=${limit ?? "none"}`, m);
    return {
      items: out.Items ?? [],
      count: out.Count ?? 0,
      scannedCount: out.ScannedCount ?? 0,
      lastEvaluatedKey: out.LastEvaluatedKey ?? null,
      nextCursor: encodeCursor(out.LastEvaluatedKey) ?? null,
      _meta: m,
    };
  }

  // ---- Transactional (atomic) -------------------------------------------

  // TransactGetItems. Atomic snapshot of up to 100 items. 2x read cost.
  // Used to pull a post AND its author together.
  async transactGet(items: KeyRef[]) {
    const { out, ms } = await this.timed(() =>
      this.doc.send(
        new TransactGetCommand({
          TransactItems: items.map((i) => ({
            Get: { TableName: this.table, Key: keyOf(i) },
          })),
          ReturnConsumedCapacity: "TOTAL",
        }),
      ),
    );
    const m = meta("TransactGetItems", ms, out.ConsumedCapacity);
    narrate("TransactGetItems", `${items.length} item(s) atomically`, m);
    return {
      items: (out.Responses ?? []).map((r) => r.Item ?? null),
      _meta: m,
    };
  }

  // TransactWriteItems. All-or-nothing across two items: create a new post AND
  // bump the author's postCount. The Put is guarded (attribute_not_exists), the
  // Update requires the profile to exist. 2x write cost. clientRequestToken
  // makes it idempotent for 10 minutes.
  async transactWrite(post: KeyRef & PostBody, clientRequestToken?: string) {
    try {
      const { out, ms } = await this.timed(() =>
        this.doc.send(
          new TransactWriteCommand({
            ClientRequestToken: clientRequestToken,
            TransactItems: [
              {
                Put: {
                  TableName: this.table,
                  Item: {
                    PK: pk(post.userId),
                    SK: postSk(post.ts as string),
                    postId: post.postId,
                    body: post.body,
                    likes: post.likes,
                  },
                  ConditionExpression: "attribute_not_exists(SK)",
                },
              },
              {
                Update: {
                  TableName: this.table,
                  Key: { PK: pk(post.userId), SK: PROFILE },
                  UpdateExpression: "SET postCount = postCount + :one",
                  ConditionExpression: "attribute_exists(PK)",
                  ExpressionAttributeValues: { ":one": 1 },
                },
              },
            ],
            ReturnConsumedCapacity: "TOTAL",
          }),
        ),
      );
      const m = meta("TransactWriteItems", ms, out.ConsumedCapacity);
      narrate(
        "TransactWriteItems",
        `new post + postCount++ for ${pk(post.userId)}`,
        m,
      );
      return { ok: true, _meta: m };
    } catch (err: any) {
      if (err?.name === "TransactionCanceledException") {
        // The whole transaction rolled back. Surface why each action failed.
        const reasons = (err.CancellationReasons ?? []).map((r: any) => r.Code);
        throw new ConflictException(
          `Transaction cancelled — all-or-nothing rollback. Reasons: ${JSON.stringify(reasons)}`,
        );
      }
      throw err;
    }
  }
}
