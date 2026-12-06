import { PlaybackControlModeSchema, UpdateRoomSettingsSchema } from '@gyanix/shared';
import { rateLimit } from '../middleware/rateLimit.js';
import { Router, type Request } from 'express';
import { z } from 'zod';
import { createUserClient } from '../config/supabase.js';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.js';
import { asyncRoute } from '../middleware/asyncRoute.js';
import { createError } from '../middleware/errorHandler.js';
import { assertDb, recordId, visibleRecord } from '../services/database.js';
import { roomService, roomVideo } from '../services/roomService.js';

export const roomsRouter = Router();
roomsRouter.use(requireAuth);
const context = (req: Request) => {
  const { accessToken, user } = req as AuthenticatedRequest;
  return { db: createUserClient(accessToken), userId: user.id };
};
const roomId = (req: Request) => recordId.parse(req.params['id']);
const pin = z.string().trim().max(20).optional().nullable();
const videoId = z.string().regex(/^[\w-]{11}$/);
const stroke = z.object({
  points: z
    .array(z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)]))
    .min(1)
    .max(400),
});
roomsRouter.get(
  '/',
  asyncRoute(async (req, res) => {
    res.json({ success: true, data: await roomService.listRooms(context(req).db) });
  }),
);
roomsRouter.post(
  '/',
  asyncRoute(async (req, res) => {
    const input = z
      .object({
        name: z.string().trim().min(3).max(80),
        topic: z.string().trim().min(2).max(100),
        description: z.string().trim().max(1000).default(''),
        visibility: z.enum(['public', 'friends', 'private']).default('public'),
        currentVideoUrl: z.string().max(450).optional().nullable(),
        pin,
        maxParticipants: z.number().int().min(2).max(16).default(6),
        memberControl: z.boolean().default(false),
        playbackControlMode: PlaybackControlModeSchema.optional(),
        scheduled: z.string().datetime({ offset: true }).optional().nullable(),
      })
      .parse(req.body);
    const { db } = context(req);
    const controlMode = input.playbackControlMode ?? (input.memberControl ? 'everyone' : 'host_only');
    const { data, error } = await db.rpc('create_study_room', {
      name: input.name,
      topic: input.topic,
      description: input.description,
      visibility: input.visibility,
      pin: input.pin ?? null,
      capacity: input.maxParticipants,
      video: roomVideo(input.currentVideoUrl),
      member_control: controlMode === 'everyone',
      scheduled: input.scheduled ?? null,
    });
    if (error?.code === '23514' && error.message === 'Too many active rooms') {
      throw createError(
        'You have 12 open study rooms. Close one before creating another.',
        409,
        'ROOM_LIMIT',
      );
    }
    const createdId = visibleRecord(data, error, 'Study room');
    if (controlMode === 'locked') {
      const lockResult = await db.rpc('update_room_settings', {
        target: createdId,
        new_name: input.name,
        new_topic: input.topic,
        new_description: input.description,
        new_visibility: input.visibility,
        new_control_mode: 'locked',
        new_pin: input.pin ?? null,
        clear_pin: false,
        new_capacity: input.maxParticipants,
      });
      assertDb(lockResult.error);
    }
    res.status(201).json({ success: true, data: { id: createdId } });
  }),
);
roomsRouter.post(
  '/join-by-code',
  rateLimit(12, 60_000),
  asyncRoute(async (req, res) => {
    const input = z
      .object({
        code: z
          .string()
          .trim()
          .regex(/^[A-Za-z0-9-]{1,40}$/),
        pin,
      })
      .parse(req.body);
    const { data, error } = await context(req).db.rpc('join_study_room_with_code', {
      lookup: input.code,
      room_code: input.code,
      pin: input.pin ?? null,
    });
    res.json({ success: true, data: { id: visibleRecord(data, error, 'Study room') } });
  }),
);
roomsRouter.get(
  '/:id/preview',
  asyncRoute(async (req, res) => {
    res.json({ success: true, data: await roomService.previewRoom(context(req).db, roomId(req)) });
  }),
);
roomsRouter.get(
  '/:id',
  asyncRoute(async (req, res) => {
    res.json({ success: true, data: await roomService.getRoom(context(req).db, roomId(req)) });
  }),
);
roomsRouter.post(
  '/:id/join',
  rateLimit(10, 60_000),
  asyncRoute(async (req, res) => {
    const { accessCode, roomCode } = z
      .object({ accessCode: pin, roomCode: pin })
      .parse(req.body ?? {});
    const { data, error } = await context(req).db.rpc('join_study_room_with_code', {
      lookup: roomId(req),
      room_code: roomCode ?? null,
      pin: accessCode ?? null,
    });
    res.json({ success: true, data: { id: visibleRecord(data, error, 'Study room') } });
  }),
);
roomsRouter.patch(
  '/:id/settings',
  asyncRoute(async (req, res) => {
    const input = UpdateRoomSettingsSchema.parse(req.body);
    const { db } = context(req);
    const id = roomId(req);
    const { data, error } = await db.rpc('update_room_settings', {
      target: id,
      new_name: input.name,
      new_topic: input.topic,
      new_description: input.description,
      new_visibility: input.visibility,
      new_control_mode: input.playbackControlMode,
      new_pin: input.pin ?? null,
      clear_pin: Boolean(input.clearPin),
      new_capacity: input.maxParticipants ?? null,
    });
    visibleRecord(data, error, 'Study room');
    res.json({ success: true, data: await roomService.getRoom(db, id) });
  }),
);
roomsRouter.delete(
  '/:id/participants/:userId',
  asyncRoute(async (req, res) => {
    const { error } = await context(req).db.rpc('remove_room_participant', {
      target: roomId(req),
      member: recordId.parse(req.params['userId']),
    });
    assertDb(error);
    res.json({ success: true, data: null });
  }),
);
roomsRouter.post(
  '/:id/leave',
  asyncRoute(async (req, res) => {
    const { error } = await context(req).db.rpc('leave_study_room', { target: roomId(req) });
    assertDb(error);
    res.json({ success: true, data: null });
  }),
);
roomsRouter.post(
  '/:id/invite',
  asyncRoute(async (req, res) => {
    const { recipient } = z.object({ recipient: recordId }).parse(req.body);
    const { error } = await context(req).db.rpc('invite_to_study_room', {
      target: roomId(req),
      recipient,
    });
    assertDb(error);
    res.json({ success: true, data: null });
  }),
);
roomsRouter.post(
  '/:id/sync',
  asyncRoute(async (req, res) => {
    const input = z
      .object({
        expectedVersion: z.number().int().min(0),
        currentVideoUrl: z.string().max(450).optional(),
        timestampSeconds: z.number().int().min(0).max(86400),
        isPlaying: z.boolean(),
        queue: z.array(videoId).max(100).optional(),
      })
      .parse(req.body);
    const { data, error } = await context(req).db.rpc('update_room_playback', {
      target: roomId(req),
      expected: input.expectedVersion,
      video: roomVideo(input.currentVideoUrl),
      seconds: input.timestampSeconds,
      playing: input.isPlaying,
      new_queue: input.queue ?? null,
    });
    res.json({ success: true, data: visibleRecord(data, error, 'Playback') });
  }),
);
roomsRouter.post(
  '/:id/whiteboard',
  rateLimit(90, 60_000),
  asyncRoute(async (req, res) => {
    const { whiteboardData } = z
      .object({
        whiteboardData: z.union([
          z.object({ stroke }).strict(),
          z.object({ clear: z.literal(true) }).strict(),
        ]),
      })
      .parse(req.body);
    const { error } = await context(req).db.rpc('save_room_whiteboard', {
      target: roomId(req),
      board: whiteboardData,
    });
    assertDb(error);
    res.json({ success: true, data: null });
  }),
);
roomsRouter.get(
  '/:id/chat',
  asyncRoute(async (req, res) => {
    res.json({ success: true, data: await roomService.listChat(context(req).db, roomId(req)) });
  }),
);
roomsRouter.post(
  '/:id/chat',
  rateLimit(35, 60_000),
  asyncRoute(async (req, res) => {
    const { db, userId } = context(req);
    const { content } = z.object({ content: z.string().trim().min(1).max(2500) }).parse(req.body);
    const { error } = await db
      .from('room_messages')
      .insert({ room_id: roomId(req), sender_id: userId, content });
    assertDb(error);
    res.status(201).json({ success: true, data: null });
  }),
);
