import type { IspType } from '@subdeck/shared/models';

/**
 * ip_cache 存取端口（消费方声明，由宿主注入实现）。
 *
 * engine-adapters 不依赖 db 包：api 包 (`packages/api`) 提供 Drizzle 实现
 * (`createDbIpCachePort`)，两侧接口结构化兼容、无 import 关系。
 */
export interface IpCacheRecord {
  country: string | null;
  ispType: IspType | null;
  isNative: boolean | null;
  fraudScore: number | null;
  provider: string | null;
  /** epoch ms；过期判断由 lookup 侧完成，port 只负责存取 */
  expiresAt: number;
}

export interface IpCachePort {
  get(ip: string): Promise<IpCacheRecord | null>;
  /** upsert（按 ip 覆盖 country / ispType / isNative / fraudScore / provider / expiresAt） */
  put(ip: string, record: IpCacheRecord): Promise<void>;
}
