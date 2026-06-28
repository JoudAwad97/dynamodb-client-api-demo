import { Body, Controller, Get, Param, Post, Put, Query } from '@nestjs/common';
import { PostsService } from './posts.service';

const isTrue = (v?: string) => v === 'true' || v === '1';
const toInt = (v?: string) => (v === undefined ? undefined : Number.parseInt(v, 10));

// RESTful resource routes. The two URLs that carry the cost lesson:
//   GET /users/:id/feed  -> Query (one partition)
//   GET /posts           -> Scan  (the whole table)
// Batch + transaction calls have no clean REST verb, so they sit as action
// sub-resources of /posts.
@Controller()
export class PostsController {
  constructor(private readonly posts: PostsService) {}

  // GetItem on the author profile.
  @Get('users/:userId')
  getProfile(@Param('userId') userId: string, @Query('consistent') consistent?: string) {
    return this.posts.getProfile(userId, isTrue(consistent));
  }

  // GetItem on one post. ?consistent=true for a strong read.
  @Get('users/:userId/posts/:ts')
  getPost(
    @Param('userId') userId: string,
    @Param('ts') ts: string,
    @Query('consistent') consistent?: string,
  ) {
    return this.posts.getPost(userId, ts, isTrue(consistent));
  }

  // PutItem. ?guard=true refuses to overwrite an existing post.
  @Put('users/:userId/posts/:ts')
  putPost(
    @Param('userId') userId: string,
    @Param('ts') ts: string,
    @Body() body: { postId: string; body: string; likes: number },
    @Query('guard') guard?: string,
  ) {
    return this.posts.putPost(userId, ts, body, isTrue(guard));
  }

  // Query a user's feed (pagination + ordering live here).
  @Get('users/:userId/feed')
  feed(
    @Param('userId') userId: string,
    @Query('limit') limit?: string,
    @Query('cursor') cursor?: string,
    @Query('order') order?: string,
  ) {
    return this.posts.queryFeed(userId, toInt(limit), cursor, order === 'desc' ? 'desc' : 'asc');
  }

  // Scan the whole table.
  @Get('posts')
  scan(@Query('limit') limit?: string, @Query('cursor') cursor?: string) {
    return this.posts.scanAll(toInt(limit), cursor);
  }

  // BatchGetItem. body: { keys: [{userId, ts} | {userId, profile:true}], consistent? }
  @Post('posts/batch-get')
  batchGet(@Body() body: { keys: Array<{ userId: string; ts?: string; profile?: boolean }>; consistent?: boolean }) {
    return this.posts.batchGet(body.keys ?? [], body.consistent === true);
  }

  // BatchWriteItem. body: { puts: [{userId, ts, postId, body, likes}], deletes: [{userId, ts}] }
  @Post('posts/batch-write')
  batchWrite(
    @Body()
    body: {
      puts?: Array<{ userId: string; ts: string; postId: string; body: string; likes: number }>;
      deletes?: Array<{ userId: string; ts?: string; profile?: boolean }>;
    },
  ) {
    return this.posts.batchWrite(body.puts ?? [], body.deletes ?? []);
  }

  // TransactGetItems. body: { items: [{userId, ts} | {userId, profile:true}] }
  @Post('posts/transact-get')
  transactGet(@Body() body: { items: Array<{ userId: string; ts?: string; profile?: boolean }> }) {
    return this.posts.transactGet(body.items ?? []);
  }

  // TransactWriteItems. body: { post: {userId, ts, postId, body, likes}, clientRequestToken? }
  @Post('posts/transact-write')
  transactWrite(
    @Body()
    body: {
      post: { userId: string; ts: string; postId: string; body: string; likes: number };
      clientRequestToken?: string;
    },
  ) {
    return this.posts.transactWrite(body.post, body.clientRequestToken);
  }
}
