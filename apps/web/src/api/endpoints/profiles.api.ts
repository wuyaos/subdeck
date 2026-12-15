import type {
  CreateProfileRequest,
  ProfileDetailDto,
  ProfileSummaryDto,
  UpdateProfileRequest,
} from '@subdeck/shared';
import { request, unwrapArray, unwrapItem } from '../request';

export const profilesApi = {
  listProfiles: async () =>
    unwrapArray<ProfileSummaryDto>(await request<unknown>('/api/profiles'), 'profiles'),
  getProfile: async (id: string) =>
    unwrapItem<ProfileDetailDto>(
      await request<unknown>(`/api/profiles/${encodeURIComponent(id)}`),
      'profile',
    ),
  createProfile: async (body: CreateProfileRequest) =>
    unwrapItem<ProfileDetailDto>(
      await request<unknown>('/api/profiles', { method: 'POST', body: JSON.stringify(body) }),
      'profile',
    ),
  updateProfile: async (id: string, body: UpdateProfileRequest) =>
    unwrapItem<ProfileDetailDto>(
      await request<unknown>(`/api/profiles/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      }),
      'profile',
    ),
  rotateProfileToken: async (id: string) =>
    unwrapItem<ProfileDetailDto>(
      await request<unknown>(`/api/profiles/${encodeURIComponent(id)}/rotate-token`, {
        method: 'POST',
      }),
      'profile',
    ),
  deleteProfile: (id: string) =>
    request<{ ok: boolean }>(`/api/profiles/${encodeURIComponent(id)}`, { method: 'DELETE' }),
};
