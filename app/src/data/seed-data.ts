// The carried example. These EXACT records appear in every animation and every
// recording. Do not drift the IDs, bodies, likes, or timestamps without also
// updating project/dynamo-client-api/ (the animations read from the same set).
//
// Single-table layout: PK = USER#<id>, SK = PROFILE | POST#<ISO-8601 timestamp>.

export type ProfileItem = {
  PK: string;
  SK: 'PROFILE';
  username: string;
  displayName: string;
  postCount: number;
  joinedAt: string;
};

export type PostItem = {
  PK: string;
  SK: string; // POST#<ts>
  postId: string;
  body: string;
  likes: number;
};

export type FeedItem = ProfileItem | PostItem;

export const PROFILES: ProfileItem[] = [
  { PK: 'USER#alice', SK: 'PROFILE', username: 'alice', displayName: 'Alice Rivera', postCount: 12, joinedAt: '2024-05-20T10:00:00Z' },
  { PK: 'USER#bob',   SK: 'PROFILE', username: 'bob',   displayName: 'Bob Chen',     postCount: 3,  joinedAt: '2024-05-22T14:00:00Z' },
  { PK: 'USER#carol', SK: 'PROFILE', username: 'carol', displayName: 'Carol Diaz',   postCount: 2,  joinedAt: '2024-05-25T08:30:00Z' },
];

export const POSTS: PostItem[] = [
  // alice — 12 posts
  { PK: 'USER#alice', SK: 'POST#2024-06-01T09:00:00Z', postId: 'a1',  body: 'Shipped the new feed ranking today.',        likes: 12 },
  { PK: 'USER#alice', SK: 'POST#2024-06-01T11:30:00Z', postId: 'a2',  body: 'Coffee count three, bug count zero.',         likes: 5  },
  { PK: 'USER#alice', SK: 'POST#2024-06-01T15:45:00Z', postId: 'a3',  body: 'Hot take: single-table design is worth it.',  likes: 41 },
  { PK: 'USER#alice', SK: 'POST#2024-06-01T19:10:00Z', postId: 'a4',  body: 'Reading the DynamoDB paper again.',           likes: 8  },
  { PK: 'USER#alice', SK: 'POST#2024-06-02T08:15:00Z', postId: 'a5',  body: 'Morning run, then pair programming.',         likes: 3  },
  { PK: 'USER#alice', SK: 'POST#2024-06-02T10:05:00Z', postId: 'a6',  body: 'Query beats Scan almost every time.',         likes: 27 },
  { PK: 'USER#alice', SK: 'POST#2024-06-02T13:20:00Z', postId: 'a7',  body: 'Lunch debugging session went long.',          likes: 6  },
  { PK: 'USER#alice', SK: 'POST#2024-06-02T17:00:00Z', postId: 'a8',  body: 'Shipped pagination for the feed.',            likes: 19 },
  { PK: 'USER#alice', SK: 'POST#2024-06-02T21:40:00Z', postId: 'a9',  body: 'Late night capacity planning.',               likes: 9  },
  { PK: 'USER#alice', SK: 'POST#2024-06-03T07:50:00Z', postId: 'a10', body: 'New day, new partition key.',                 likes: 14 },
  { PK: 'USER#alice', SK: 'POST#2024-06-03T12:00:00Z', postId: 'a11', body: 'Transactions are not free.',                  likes: 33 },
  { PK: 'USER#alice', SK: 'POST#2024-06-03T16:30:00Z', postId: 'a12', body: 'Wrapping the feed service v2.',               likes: 22 },
  // bob — 3 posts
  { PK: 'USER#bob', SK: 'POST#2024-06-01T10:20:00Z', postId: 'b1', body: 'First post on the new app.',           likes: 2  },
  { PK: 'USER#bob', SK: 'POST#2024-06-02T09:00:00Z', postId: 'b2', body: 'Anyone else love GSIs?',               likes: 7  },
  { PK: 'USER#bob', SK: 'POST#2024-06-03T18:00:00Z', postId: 'b3', body: 'Deploy on Friday, living dangerously.', likes: 15 },
  // carol — 2 posts
  { PK: 'USER#carol', SK: 'POST#2024-06-01T14:00:00Z', postId: 'c1', body: 'Joining the feed team next week.',      likes: 11 },
  { PK: 'USER#carol', SK: 'POST#2024-06-02T16:45:00Z', postId: 'c2', body: 'TIL ScanIndexForward controls order.', likes: 18 },
];

export const SEED_ITEMS: FeedItem[] = [...PROFILES, ...POSTS];

// Records the recording script references by name.
export const POST_A3 = POSTS[2];                 // GetItem demo target
export const ALICE_PROFILE = PROFILES[0];        // TransactGet author + TransactWrite counter
export const POST_A11 = POSTS[10];               // TransactGet post (read post + author)
