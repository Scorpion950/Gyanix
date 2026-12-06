import { z } from 'zod';

export const PlaybackControlModeSchema = z.enum(['host_only', 'everyone', 'locked']);
export type PlaybackControlMode = z.infer<typeof PlaybackControlModeSchema>;

export const CreateRoomSchema = z.object({
  name: z.string().min(3, 'Room name must be at least 3 characters').max(80),
  topic: z.string().min(2, 'Topic is required').max(100),
  currentVideoUrl: z.string().url().optional().or(z.literal('')),
  isPrivate: z.boolean().default(false),
  accessCode: z.string().max(20).optional(),
  pin: z.string().max(20).optional(),
  maxParticipants: z.number().int().min(2).max(6).default(6),
});

export const UpdateRoomSettingsSchema = z.object({
  name: z.string().trim().min(3, 'Room name must be at least 3 characters').max(80),
  topic: z.string().trim().min(2, 'Topic is required').max(100),
  description: z.string().trim().max(1000).default(''),
  visibility: z.enum(['public', 'friends', 'private']),
  playbackControlMode: PlaybackControlModeSchema,
  pin: z.string().trim().max(20).optional().nullable(),
  clearPin: z.boolean().optional(),
  maxParticipants: z.number().int().min(2).max(16).optional(),
});

export type CreateRoomInput = z.infer<typeof CreateRoomSchema>;
export type UpdateRoomSettingsInput = z.infer<typeof UpdateRoomSettingsSchema>;

export const UpdateVideoSyncSchema = z.object({
  currentVideoUrl: z.string().optional(),
  timestampSeconds: z.number().int().min(0),
  isPlaying: z.boolean(),
});

export type UpdateVideoSyncInput = z.infer<typeof UpdateVideoSyncSchema>;

export const SaveWhiteboardSchema = z.object({
  whiteboardData: z.record(z.any()),
});

export type SaveWhiteboardInput = z.infer<typeof SaveWhiteboardSchema>;

