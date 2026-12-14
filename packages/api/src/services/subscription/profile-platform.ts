import type { PlatformRole } from '@subdeck/shared';
import type { PlatformFilter } from '@subdeck/shared/ir';

export interface ProfilePlatformInput {
  /** `?platform=` 解析结果；存在时最高优先级（'auto'/'all' 原样透传）。 */
  queryParam?: PlatformFilter;
  /** Profile 持久化的 defaultPlatform；'auto' 不生效（等价现状，交给 overrides/UA）。 */
  profileDefault?: PlatformRole;
  /** 存量 `queryOverrides.platform`（兼容字段）。 */
  overridePlatform?: PlatformFilter;
}

/**
 * /sub/:token 平台过滤优先级：
 * `?platform=` 查询参数 > `profile.defaultPlatform`（且 !== 'auto'）> `queryOverrides.platform` > UA 自动识别。
 *
 * 返回值交给 `resolveEffectivePlatform`：undefined / 'all' 兜底为不过滤，
 * 'auto' 按 UA 识别 —— 因此 `defaultPlatform === 'auto'`（或缺省）时与历史行为逐字节等价。
 */
export function resolveProfilePlatform(input: ProfilePlatformInput): PlatformFilter | undefined {
  if (input.queryParam !== undefined) return input.queryParam;
  if (input.profileDefault !== undefined && input.profileDefault !== 'auto') {
    return input.profileDefault;
  }
  return input.overridePlatform;
}
