import { Injectable } from '@nestjs/common';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';

// The one place the DocumentClient is built. Auto-marshalling means handlers
// pass and receive plain JS objects, never { S: ... } / { N: ... } shapes.
@Injectable()
export class DynamoService {
  readonly tableName = process.env.TABLE_NAME ?? 'social-feed';
  readonly doc: DynamoDBDocumentClient;

  constructor() {
    const region = process.env.AWS_REGION ?? 'us-east-1';
    const base = new DynamoDBClient({ region });
    this.doc = DynamoDBDocumentClient.from(base, {
      marshallOptions: { removeUndefinedValues: true },
    });
  }
}
