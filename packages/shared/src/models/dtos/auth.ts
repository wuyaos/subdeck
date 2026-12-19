import { z } from 'zod';

import { RuleMirrorSchema } from './profiles';

export const AuthStatusDtoSchema = z.object({
  initialized: z.boolean(),
  authenticated: z.boolean(),
  /** 仅本地环回 TEST_NO_AUTH=true 测试模式为 true；生产环境始终未设置。 */
  testNoAuth: z.boolean().optional(),
  user: z
    .object({
      id: z.string(),
      username: z.string(),
    })
    .optional(),
});
export type AuthStatusDto = z.infer<typeof AuthStatusDtoSchema>;

export const SetupAdminRequestSchema = z.object({
  username: z.string().trim().min(2).max(64).default('admin'),
  password: z.string().min(10).max(256),
});
export type SetupAdminRequest = z.infer<typeof SetupAdminRequestSchema>;

export const LoginRequestSchema = z.object({
  username: z.string().trim().min(1),
  password: z.string().min(1),
});
export type LoginRequest = z.infer<typeof LoginRequestSchema>;

export const ChangePasswordRequestSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(10).max(256),
});
export type ChangePasswordRequest = z.infer<typeof ChangePasswordRequestSchema>;

export const RuntimeKindSchema = z.enum(['node', 'bun', 'cloudflare-workers']);
export type RuntimeKind = z.infer<typeof RuntimeKindSchema>;

export const SystemHealthDtoSchema = z.object({
  ok: z.boolean(),
  runtime: RuntimeKindSchema,
  version: z.string(),
});
export type SystemHealthDto = z.infer<typeof SystemHealthDtoSchema>;

export const SystemSettingsDtoSchema = z.object({
  defaultFetchUserAgent: z.string().default('mihomo'),
  upstreamProxyEnabled: z.boolean().default(false),
  upstreamProxyUrlRedacted: z.string().nullable().default(null),
  hasUpstreamProxy: z.boolean().default(false),
  brandingTitle: z.string().default('SubDeck'),
  ruleMirror: RuleMirrorSchema.default('jsdelivr-testingcf'),
  ruleMirrorProxyPrefix: z.string().nullable().default(null),
  updatedAt: z.number().int().default(0),
});
export type SystemSettingsDto = z.infer<typeof SystemSettingsDtoSchema>;

export const UpdateSystemSettingsRequestSchema = z.object({
  defaultFetchUserAgent: z.string().trim().min(1).max(256).optional(),
  upstreamProxyEnabled: z.boolean().optional(),
  upstreamProxyUrl: z.string().max(512).nullable().optional(),
  brandingTitle: z.string().trim().min(1).max(80).optional(),
  ruleMirror: RuleMirrorSchema.optional(),
  ruleMirrorProxyPrefix: z.string().trim().max(512).nullable().optional(),
});
export type UpdateSystemSettingsRequest = z.infer<typeof UpdateSystemSettingsRequestSchema>;

export const AuditLogDtoSchema = z.object({
  id: z.string(),
  category: z.string(),
  action: z.string(),
  targetId: z.string().nullable(),
  level: z.enum(['info', 'warn', 'error']),
  detail: z.record(z.unknown()),
  createdAt: z.number().int(),
});
export type AuditLogDto = z.infer<typeof AuditLogDtoSchema>;
