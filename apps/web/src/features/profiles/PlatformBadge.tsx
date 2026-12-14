import type { PlatformRole } from '@subdeck/shared';
import { Badge } from '@/components/ui/Primitives';
import { profilePlatformEntry } from './profile-form';

/** Profile 列表卡片上的默认下发平台徽章（'auto' 不显示）。 */
export function PlatformBadge({
  platform,
  className,
}: {
  platform: PlatformRole;
  className?: string;
}) {
  const entry = profilePlatformEntry({ defaultPlatform: platform });
  if (!entry) return null;
  return (
    <span className="inline-flex shrink-0" title={entry.description}>
      <Badge tone="violet" className={`whitespace-nowrap ${className ?? ''}`}>
        {entry.label}
      </Badge>
    </span>
  );
}
