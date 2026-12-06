import { Router, type Request } from 'express';
import { z } from 'zod';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import { asyncRoute } from '../middleware/asyncRoute.js';
import { rateLimit } from '../middleware/rateLimit.js';
import { createUserClient, supabaseAdmin } from '../config/supabase.js';
import { assertDb, isSchemaMismatchError, recordId, visibleRecord } from '../services/database.js';
import { createError } from '../middleware/errorHandler.js';
import {
  communityFeedService as feed,
  addAuthors,
  projectFields,
} from '../services/communityFeedService.js';
import {
  CreatePostSchema,
  CreateCommentSchema,
  CreateReportSchema,
  CreateCommunitySchema,
  CreateProjectSchema,
} from '@gyanix/shared';

export const socialFeedRouter = Router();
socialFeedRouter.use(requireAuth);
const write = rateLimit(25, 60_000);
const context = (req: Request) => {
  const { user, accessToken } = req as AuthenticatedRequest;
  return { db: createUserClient(accessToken), user: user.id };
};
const idFor = (req: Request) => recordId.parse(req.params['id']);

socialFeedRouter.get(
  '/posts',
  asyncRoute(async (req, res) => {
    const { db, user } = context(req);
    const input = z
      .object({
        feedType: z.string().max(30).default('all'),
        moderation: z
          .enum(['true', 'false'])
          .default('false')
          .transform((value) => value === 'true'),
        communityId: recordId.optional(),
        sort: z.enum(['new', 'popular', 'relevant']).default('new'),
        limit: z.coerce.number().int().min(1).max(50).default(20),
        offset: z.coerce.number().int().min(0).max(10000).default(0),
      })
      .parse(req.query);
    res.json({ success: true, data: await feed.listPosts(db, user, input) });
  }),
);
socialFeedRouter.post(
  '/posts',
  write,
  asyncRoute(async (req, res) => {
    const { db, user } = context(req);
    res.status(201).json({
      success: true,
      data: await feed.createPost(db, user, CreatePostSchema.parse(req.body)),
    });
  }),
);
socialFeedRouter.patch(
  '/posts/:id',
  write,
  asyncRoute(async (req, res) => {
    const { db, user } = context(req);
    const input = CreatePostSchema.pick({
      title: true,
      content: true,
      codeSnippet: true,
      tags: true,
      mediaUrl: true,
    })
      .partial()
      .parse(req.body);
    const { data, error } = await db
      .from('posts')
      .update({
        title: input.title,
        content: input.content,
        code_snippet: input.codeSnippet,
        tags: input.tags,
        media_url: input.mediaUrl,
        updated_at: new Date().toISOString(),
      })
      .eq('id', idFor(req))
      .eq('author_id', user)
      .select()
      .maybeSingle();
    res.json({ success: true, data: visibleRecord(data, error, 'Post') });
  }),
);
socialFeedRouter.put(
  '/posts/:id/moderation',
  write,
  asyncRoute(async (req, res) => {
    const { db } = context(req);
    const { hidden } = z.object({ hidden: z.boolean() }).parse(req.body);
    const { error } = await db.rpc('moderate_community_post', { target: idFor(req), hidden });
    assertDb(error);
    res.json({ success: true, data: null });
  }),
);
socialFeedRouter.put(
  '/posts/:id/vote',
  write,
  asyncRoute(async (req, res) => {
    const { db, user } = context(req);
    const { value } = z.object({ value: z.number().int().min(-1).max(1) }).parse(req.body);
    res.json({ success: true, data: await feed.vote(db, user, idFor(req), value) });
  }),
);
socialFeedRouter.post(
  '/posts/:id/like',
  write,
  asyncRoute(async (req, res) => {
    const { db, user } = context(req);
    const id = idFor(req);
    const { data, error } = await db
      .from('post_likes')
      .select('value')
      .eq('post_id', id)
      .eq('user_id', user)
      .maybeSingle();
    assertDb(error);
    res.json({ success: true, data: await feed.vote(db, user, id, data?.value === 1 ? 0 : 1) });
  }),
);
socialFeedRouter.put(
  '/posts/:id/bookmark',
  write,
  asyncRoute(async (req, res) => {
    const { db, user } = context(req);
    const id = idFor(req);
    const { saved } = z.object({ saved: z.boolean() }).parse(req.body);
    const result = saved
      ? await db
          .from('post_bookmarks')
          .upsert(
            { post_id: id, user_id: user },
            { onConflict: 'post_id,user_id', ignoreDuplicates: true },
          )
      : await db.from('post_bookmarks').delete().eq('post_id', id).eq('user_id', user);
    assertDb(result.error);
    res.json({ success: true, data: { saved } });
  }),
);
socialFeedRouter.delete(
  '/posts/:id',
  write,
  asyncRoute(async (req, res) => {
    const { db, user } = context(req);
    const { data, error } = await db
      .from('posts')
      .delete()
      .eq('id', idFor(req))
      .eq('author_id', user)
      .select('id')
      .maybeSingle();
    res.json({ success: true, data: visibleRecord(data, error, 'Post') });
  }),
);
socialFeedRouter.get(
  '/posts/:id/comments',
  asyncRoute(async (req, res) => {
    res.json({ success: true, data: await feed.listComments(context(req).db, idFor(req)) });
  }),
);
socialFeedRouter.post(
  '/posts/:id/comments',
  write,
  asyncRoute(async (req, res) => {
    const { db, user } = context(req);
    const input = CreateCommentSchema.parse({ ...req.body, postId: idFor(req) });
    res.status(201).json({ success: true, data: await feed.createComment(db, user, input) });
  }),
);
socialFeedRouter.delete(
  '/comments/:id',
  write,
  asyncRoute(async (req, res) => {
    const { db, user } = context(req);
    const { data, error } = await db
      .from('comments')
      .delete()
      .eq('id', idFor(req))
      .eq('author_id', user)
      .select('id')
      .maybeSingle();
    res.json({ success: true, data: visibleRecord(data, error, 'Comment') });
  }),
);
socialFeedRouter.post(
  '/reports',
  rateLimit(8, 60_000),
  asyncRoute(async (req, res) => {
    const { db, user } = context(req);
    const input = CreateReportSchema.parse(req.body);
    const target =
      input.targetType === 'post'
        ? await db.from('posts').select('id').eq('id', input.targetId).maybeSingle()
        : input.targetType === 'comment'
          ? await db.from('comments').select('id').eq('id', input.targetId).maybeSingle()
          : await db.from('profiles').select('id').eq('auth_user_id', input.targetId).maybeSingle();
    visibleRecord(target.data, target.error, 'Report target');
    const { data, error } = await db
      .from('content_reports')
      .insert({
        reporter_id: user,
        target_type: input.targetType,
        target_id: input.targetId,
        reason: input.reason,
        details: input.details,
      })
      .select('id')
      .single();
    res.status(201).json({ success: true, data: visibleRecord(data, error, 'Report') });
  }),
);

socialFeedRouter.get(
  '/communities',
  asyncRoute(async (req, res) => {
    const { db, user } = context(req);
    res.json({ success: true, data: await feed.listCommunities(db, user) });
  }),
);
socialFeedRouter.post(
  '/communities',
  write,
  asyncRoute(async (req, res) => {
    const input = CreateCommunitySchema.parse(req.body);
    const { data, error } = await context(req).db.rpc('add_community', {
      name: input.name,
      slug: input.slug,
      description: input.description,
      visibility: input.isPrivate,
    });
    res.status(201).json({
      success: true,
      data: { ...visibleRecord(data, error, 'Community'), isMember: true, role: 'admin' },
    });
  }),
);
socialFeedRouter.get(
  '/communities/:slug',
  asyncRoute(async (req, res) => {
    const { db, user } = context(req);
    const slug = z
      .string()
      .regex(/^[a-z0-9-]{3,80}$/)
      .parse(req.params['slug']);
    const [result] = await feed.listCommunities(db, user, slug);
    res.json({ success: true, data: visibleRecord(result ?? null, null, 'Community') });
  }),
);
socialFeedRouter.post(
  '/communities/:id/join',
  write,
  asyncRoute(async (req, res) => {
    const { db, user } = context(req);
    const id = idFor(req);
    const { joined } = z.object({ joined: z.boolean().optional() }).parse(req.body ?? {});
    const current = await db
      .from('community_members')
      .select('id')
      .eq('community_id', id)
      .eq('user_id', user)
      .maybeSingle();
    assertDb(current.error);
    const { data, error } = await db.rpc('set_community_membership', {
      target: id,
      desired: joined ?? !current.data,
    });
    assertDb(error);
    res.json({ success: true, data: { joined: data } });
  }),
);
socialFeedRouter.patch(
  '/communities/:id',
  write,
  asyncRoute(async (req, res) => {
    const { db, user } = context(req);
    const input = CreateCommunitySchema.pick({ name: true, description: true, isPrivate: true })
      .partial()
      .parse(req.body);
    const { data, error } = await db
      .from('communities')
      .update({ name: input.name, description: input.description, is_private: input.isPrivate })
      .eq('id', idFor(req))
      .eq('creator_id', user)
      .select()
      .maybeSingle();
    res.json({ success: true, data: visibleRecord(data, error, 'Community') });
  }),
);
socialFeedRouter.delete(
  '/communities/:id',
  write,
  asyncRoute(async (req, res) => {
    const { db, user } = context(req);
    const id = idFor(req);
    const { error } = await db.rpc('delete_community', { target: id });
    if (error) {
      if (!isSchemaMismatchError(error)) assertDb(error);
      const { data: comm, error: readErr } = await supabaseAdmin
        .from('communities')
        .select('id,creator_id')
        .eq('id', id)
        .maybeSingle();
      const existing = visibleRecord(comm, readErr, 'Community');
      if (existing.creator_id !== user) {
        throw createError('Only the community owner can delete this community.', 403, 'FORBIDDEN');
      }
      const [delPosts, unlinkProjects, delMembers] = await Promise.all([
        supabaseAdmin.from('posts').delete().eq('community_id', id),
        supabaseAdmin.from('projects').update({ community_id: null }).eq('community_id', id),
        supabaseAdmin.from('community_members').delete().eq('community_id', id),
      ]);
      assertDb(delPosts.error);
      assertDb(unlinkProjects.error);
      assertDb(delMembers.error);
      const delComm = await supabaseAdmin.from('communities').delete().eq('id', id);
      assertDb(delComm.error);
    }
    res.json({ success: true, data: { id } });
  }),
);
socialFeedRouter.get(
  '/communities/:id/members',
  asyncRoute(async (req, res) => {
    const { db } = context(req);
    const { data, error } = await db
      .from('community_members')
      .select('user_id,role,joined_at')
      .eq('community_id', idFor(req))
      .limit(200);
    assertDb(error);
    const result = await addAuthors(
      db,
      (data ?? []).map((row) => ({ ...row, author_id: row.user_id })),
    );
    res.json({
      success: true,
      data: result.map(({ author, ...row }) => ({
        ...row,
        profile: author,
        user: author,
        username: author?.username,
        display_name: author?.display_name,
        avatar_url: author?.avatar_url,
      })),
    });
  }),
);
socialFeedRouter.put(
  '/communities/:id/members/:userId',
  write,
  asyncRoute(async (req, res) => {
    const { role } = z.object({ role: z.enum(['moderator', 'member', 'remove']) }).parse(req.body);
    const { error } = await context(req).db.rpc('manage_community_member', {
      target: idFor(req),
      member: recordId.parse(req.params['userId']),
      new_role: role,
    });
    assertDb(error);
    res.json({ success: true, data: null });
  }),
);

socialFeedRouter.get(
  '/projects',
  asyncRoute(async (req, res) => {
    const { db } = context(req);
    const { data, error } = await db
      .from('projects')
      .select('*')
      .order('updated_at', { ascending: false })
      .limit(100);
    assertDb(error);
    res.json({ success: true, data: await addAuthors(db, data ?? []) });
  }),
);
socialFeedRouter.post(
  '/projects',
  write,
  asyncRoute(async (req, res) => {
    const { db, user } = context(req);
    const { data, error } = await db
      .from('projects')
      .insert({ author_id: user, ...projectFields(CreateProjectSchema.parse(req.body)) })
      .select()
      .single();
    res.status(201).json({ success: true, data: visibleRecord(data, error, 'Project') });
  }),
);
socialFeedRouter.patch(
  '/projects/:id',
  write,
  asyncRoute(async (req, res) => {
    const { db, user } = context(req);
    const { data, error } = await db
      .from('projects')
      .update({
        ...projectFields(CreateProjectSchema.partial().parse(req.body)),
        updated_at: new Date().toISOString(),
      })
      .eq('id', idFor(req))
      .eq('author_id', user)
      .select()
      .maybeSingle();
    res.json({ success: true, data: visibleRecord(data, error, 'Project') });
  }),
);
socialFeedRouter.delete(
  '/projects/:id',
  write,
  asyncRoute(async (req, res) => {
    const { db, user } = context(req);
    const projectId = idFor(req);
    const { data: existing, error: readErr } = await db
      .from('projects')
      .select('id, author_id')
      .eq('id', projectId)
      .maybeSingle();
    const project = visibleRecord(existing, readErr, 'Project');
    if (project.author_id !== user) {
      throw createError('Only the project author can delete this project.', 403, 'FORBIDDEN');
    }
    const { data, error } = await db
      .from('projects')
      .delete()
      .eq('id', projectId)
      .eq('author_id', user)
      .select('id')
      .maybeSingle();
    res.json({ success: true, data: visibleRecord(data, error, 'Project') });
  }),
);
socialFeedRouter.get(
  '/projects/:id/applications',
  asyncRoute(async (req, res) => {
    const { db } = context(req);
    const { data, error } = await db
      .from('project_applications')
      .select('*')
      .eq('project_id', idFor(req))
      .order('created_at')
      .limit(100);
    assertDb(error);
    const apps = await addAuthors(
      db,
      (data ?? []).map((row) => ({ ...row, author_id: row.applicant_id })),
    );
    res.json({ success: true, data: apps });
  }),
);
socialFeedRouter.post(
  '/projects/:id/applications',
  write,
  asyncRoute(async (req, res) => {
    const { db, user } = context(req);
    const id = idFor(req);
    const { note } = z.object({ note: z.string().trim().min(2).max(1000) }).parse(req.body);
    const project = await db
      .from('projects')
      .select('author_id,is_recruiting')
      .eq('id', id)
      .maybeSingle();
    const item = visibleRecord(project.data, project.error, 'Project');
    if (!item.is_recruiting || item.author_id === user)
      throw createError('This project is not accepting your application.', 409, 'PROJECT_CLOSED');
    const { data, error } = await supabaseAdmin
      .from('project_applications')
      .insert({ project_id: id, applicant_id: user, note })
      .select()
      .single();
    res.status(201).json({ success: true, data: visibleRecord(data, error, 'Application') });
  }),
);
socialFeedRouter.patch(
  '/projects/:id/applications/:userId',
  write,
  asyncRoute(async (req, res) => {
    const { db, user } = context(req);
    const id = idFor(req);
    const { status } = z.object({ status: z.enum(['accepted', 'declined']) }).parse(req.body);
    const project = await db
      .from('projects')
      .select('id')
      .eq('id', id)
      .eq('author_id', user)
      .maybeSingle();
    visibleRecord(project.data, project.error, 'Project');
    const { data, error } = await supabaseAdmin
      .from('project_applications')
      .update({ status })
      .eq('project_id', id)
      .eq('applicant_id', recordId.parse(req.params['userId']))
      .eq('status', 'pending')
      .select()
      .maybeSingle();
    res.json({ success: true, data: visibleRecord(data, error, 'Pending application') });
  }),
);
