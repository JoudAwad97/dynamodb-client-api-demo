import type { ConsumedCapacity } from '@aws-sdk/client-dynamodb';

// ReturnConsumedCapacity comes back as a single object for item/query/scan ops
// and as an ARRAY (one per table) for batch + transaction ops. Sum either shape.
export function totalCapacity(cc?: ConsumedCapacity | ConsumedCapacity[]): number {
  if (!cc) return 0;
  const arr = Array.isArray(cc) ? cc : [cc];
  return arr.reduce((sum, c) => sum + (c.CapacityUnits ?? 0), 0);
}

export type CallMeta = {
  op: string;
  ms: number;
  capacityUnits: number;
  consumedCapacity: ConsumedCapacity | ConsumedCapacity[] | null;
};

export function meta(
  op: string,
  ms: number,
  cc?: ConsumedCapacity | ConsumedCapacity[],
): CallMeta {
  return {
    op,
    ms: Number(ms.toFixed(2)),
    capacityUnits: totalCapacity(cc),
    consumedCapacity: cc ?? null,
  };
}

// One narrated line per call, sized to read on camera: operation, what it
// touched, latency, and the REAL consumed capacity straight from the response.
export function narrate(op: string, detail: string, m: CallMeta): void {
  // eslint-disable-next-line no-console
  console.log(`▶ ${op}  ${detail}`);
  // eslint-disable-next-line no-console
  console.log(
    `  ↳ ${m.ms.toFixed(2)}ms · ${m.capacityUnits} capacity unit(s) · ConsumedCapacity: ${JSON.stringify(m.consumedCapacity)}`,
  );
}
