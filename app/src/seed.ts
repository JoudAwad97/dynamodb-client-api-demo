// Idempotent seed: clears the table, then writes the exact 20 records the
// animations use. Run `npm run seed` before every recording take so each demo
// starts from postCount=12 and alice's 12 posts.

import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import {
  BatchWriteCommand,
  DynamoDBDocumentClient,
  ScanCommand,
} from '@aws-sdk/lib-dynamodb';
import { SEED_ITEMS } from './data/seed-data';

const region = process.env.AWS_REGION ?? 'us-east-1';
const table = process.env.TABLE_NAME ?? 'social-feed';

const doc = DynamoDBDocumentClient.from(new DynamoDBClient({ region }), {
  marshallOptions: { removeUndefinedValues: true },
});

const chunk = <T>(arr: T[], n: number): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
};

async function writeBatches(requests: any[]) {
  for (const group of chunk(requests, 25)) {
    let unprocessed: any = { [table]: group };
    let attempt = 0;
    while (unprocessed[table]?.length && attempt < 5) {
      const res = await doc.send(new BatchWriteCommand({ RequestItems: unprocessed }));
      unprocessed = res.UnprocessedItems ?? {};
      attempt += 1;
    }
  }
}

async function clearTable() {
  let startKey: Record<string, any> | undefined;
  const keys: Array<{ PK: any; SK: any }> = [];
  do {
    const res = await doc.send(
      new ScanCommand({
        TableName: table,
        ProjectionExpression: 'PK, SK',
        ExclusiveStartKey: startKey,
      }),
    );
    for (const item of res.Items ?? []) keys.push({ PK: item.PK, SK: item.SK });
    startKey = res.LastEvaluatedKey;
  } while (startKey);

  if (keys.length) {
    await writeBatches(keys.map((Key) => ({ DeleteRequest: { Key } })));
  }
  return keys.length;
}

async function main() {
  // eslint-disable-next-line no-console
  console.log(`Seeding ${table} in ${region} ...`);
  const deleted = await clearTable();
  // eslint-disable-next-line no-console
  console.log(`  cleared ${deleted} existing item(s)`);
  await writeBatches(SEED_ITEMS.map((Item) => ({ PutRequest: { Item } })));
  // eslint-disable-next-line no-console
  console.log(`  wrote ${SEED_ITEMS.length} item(s): 3 profiles + 17 posts`);
  // eslint-disable-next-line no-console
  console.log('Done.');
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error(err);
  process.exit(1);
});
