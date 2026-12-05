import type { CreatePostInput, CreateCommentInput, CreateProjectInput } from '@gyanix/shared';
import { createUserClient } from '../config/supabase.js';
import { assertDb, visibleRecord } from './database.js';

type Client = ReturnType<typeof createUserClient>;
type Row = { author_id: string };
const feedTypes: Record<string, string> = {
  doubts: 'doubt',
  projects: 'project',
  milestones: 'milestone',
  resources: 'resource',
};

export async function addAuthors<T extends Row>(db: Client, rows: T[]) {
  if (!rows.length) return [];
  const people = await db
    .from('profiles')
    .select('id,auth_user_id,username,display_name,avatar_url')
    .in('auth_user_id', [...new Set(rows.map(({ author_id }) => author_id))]);
  assertDb(people.error);
  const authors = new Map((people.data ?? []).map((person) => [person.auth_user_id, person]));
  return rows.map((row) => ({ ...row, author: authors.get(row.author_id) ?? null }));
}

export const communityFeedService = {
  async listPosts(
    db: Client,
    user: string,
    options: {
      communityId?: string | undefined;
      feedType: string;
      sort: string;
      moderation?: boolean;
      limit: number;
      offset: number;
    },
  ) {
    let query = db
      .from('posts')
      .select('*,community:communities(id,name,slug)')
      .eq('moderation_status', 'approved')
      .range(options.offset, options.offset + options.limit - 1);
    if (options.moderation && options.communityId) {
      const role = await db.rpc('community_role', { target: options.communityId });
      assertDb(role.error);
      if (role.data === 'admin' || role.data === 'moderator')
        query = query.eq('community_hidden', true);
      else return [];
    } else {
      query = query.eq('community_hidden', false);
    }
    if (options.sort === 'popular' || options.sort === 'relevant')
      query = query.order('likes_count', { ascending: false });
    if (options.sort === 'relevant') {
      const membership = await db
        .from('community_members')
        .select('community_id')
        .eq('user_id', user);
      assertDb(membership.error);
      const ids = membership.data?.map((row) => row.community_id) ?? [];
      if (ids.length) query = query.or(`community_id.is.null,community_id.in.(${ids.join(',')})`);
    }
    if (options.communityId) query = query.eq('community_id', options.communityId);
    const type = feedTypes[options.feedType];
    if (type) query = query.eq('post_type', type);
    if (options.feedType === 'bookmarks') {
      const marked = await db
        .from('post_bookmarks')
        .select('post_id')
        .eq('user_id', user)
        .limit(1000);
      assertDb(marked.error);
      if (!marked.data?.length) return [];
      query = query.in(
        'id',
        marked.data.map((row) => row.post_id),
      );
    }
    const { data, error } = await query.order('created_at', { ascending: false }).order('id');
    assertDb(error);
    if (!data?.length) return [];
    const ids = data.map((post) => post.id);
    const [votes, marks, posts] = await Promise.all([
      db.from('post_likes').select('post_id,value').eq('user_id', user).in('post_id', ids),
      db.from('post_bookmarks').select('post_id').eq('user_id', user).in('post_id', ids),
      addAuthors(db, data),
    ]);
    assertDb(votes.error);
    assertDb(marks.error);
    const values = new Map((votes.data ?? []).map((vote) => [vote.post_id, vote.value]));
    const bookmarks = new Set((marks.data ?? []).map((item) => item.post_id));
    return posts.map((post) => ({
      ...post,
      vote: values.get(post.id) ?? 0,
      isLiked: values.get(post.id) === 1,
      bookmarked: bookmarks.has(post.id),
    }));
  },

  async createPost(db: Client, user: string, input: CreatePostInput) {
    if (input.lectureItemId) {
      const lecture = await db
        .from('path_items')
        .select('id')
        .eq('id', input.lectureItemId)
        .maybeSingle();
      visibleRecord(lecture.data, lecture.error, 'Lecture');
    }
    const { data, error } = await db
      .from('posts')
      .insert({
        author_id: user,
        community_id: input.communityId,
        post_type: input.postType,
        title: input.title,
        content: input.content,
        code_snippet: input.codeSnippet,
        lecture_item_id: input.lectureItemId,
        timestamp_seconds: input.timestampSeconds,
        tags: input.tags,
        media_url: input.mediaUrl,
      })
      .select()
      .single();
    return (await addAuthors(db, [visibleRecord(data, error, 'Post')]))[0];
  },

  async vote(db: Client, user: string, id: string, value: number) {
    const post = await db.from('posts').select('id').eq('id', id).maybeSingle();
    visibleRecord(post.data, post.error, 'Post');
    const result = value
      ? await db
          .from('post_likes')
          .upsert({ post_id: id, user_id: user, value }, { onConflict: 'post_id,user_id' })
      : await db.from('post_likes').delete().eq('post_id', id).eq('user_id', user);
    assertDb(result.error);
    const count = await db.from('posts').select('likes_count').eq('id', id).single();
    return {
      vote: value,
      liked: value === 1,
      count: visibleRecord(count.data, count.error, 'Post').likes_count,
    };
  },

  async listComments(db: Client, id: string) {
    const post = await db.from('posts').select('id').eq('id', id).maybeSingle();
    visibleRecord(post.data, post.error, 'Post');
    const { data, error } = await db
      .from('comments')
      .select('*')
      .eq('post_id', id)
      .order('created_at')
      .limit(200);
    assertDb(error);
    const rows = await addAuthors(db, data ?? []);
    type Comment = (typeof rows)[number] & { replies: Comment[] };
    const map = new Map<string, Comment>(rows.map((item) => [item.id, { ...item, replies: [] }]));
    const roots: Comment[] = [];
    for (const row of map.values()) {
      const parent = row.parent_id ? map.get(row.parent_id) : undefined;
      if (parent) parent.replies.push(row);
      else roots.push(row);
    }
    return roots;
  },

  async createComment(db: Client, user: string, input: CreateCommentInput) {
    const { data, error } = await db
      .from('comments')
      .insert({
        post_id: input.postId,
        author_id: user,
        parent_id: input.parentId,
        content: input.content,
        timestamp_seconds: input.timestampSeconds,
        is_doubt_answer: input.isDoubtAnswer,
      })
      .select()
      .single();
    return (await addAuthors(db, [visibleRecord(data, error, 'Comment')]))[0];
  },

  async listCommunities(db: Client, user: string, slug?: string) {
    let query = db.from('communities').select('*').order('name').limit(100);
    if (slug) query = query.eq('slug', slug);
    const { data, error } = await query;
    assertDb(error);
    if (!data?.length) return [];
    const membership = await db
      .from('community_members')
      .select('community_id,role')
      .eq('user_id', user)
      .in(
        'community_id',
        data.map((item) => item.id),
      );
    assertDb(membership.error);
    const roles = new Map((membership.data ?? []).map((item) => [item.community_id, item.role]));
    return data.map((item) => ({
      ...item,
      isMember: roles.has(item.id) || item.creator_id === user,
      role: roles.get(item.id),
    }));
  },
};

export function projectFields(input: {
  [K in keyof CreateProjectInput]?: CreateProjectInput[K] | undefined;
}) {
  return {
    title: input.title,
    description: input.description,
    cover_url: input.coverUrl || undefined,
    repo_url: input.repoUrl || undefined,
    live_demo_url: input.liveDemoUrl || undefined,
    tech_stack: input.techStack,
    feedback_requests: input.feedbackRequests,
    status: input.status,
    is_recruiting: input.isRecruiting,
    progress_note: input.progressNote,
    community_id: input.communityId,
  };
}
