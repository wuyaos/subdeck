/**
 * Programmatically extracted from OpenClash-Rules/config/general.ini.
 * Compact O(N) representation (116 regions + 16 special rules) with JS/V8/workerd-safe regexes.
 * Emitted US flag is normalized to 🇺🇸 (U+1F1FA U+1F1F8) while matching both 🇺🇸 and 🇺🇲.
 */

import { REGION_EMOJI_PART_1 } from './region-emoji-1';
import { REGION_EMOJI_PART_2 } from './region-emoji-2';
import { REGION_EMOJI_PART_3 } from './region-emoji-3';
import type { RegionEmojiEntry } from './types';

export * from './regex-specs';
export * from './special-rules';
export * from './types';

export const REGION_EMOJI_TABLE: readonly RegionEmojiEntry[] = [
  ...REGION_EMOJI_PART_1,
  ...REGION_EMOJI_PART_2,
  ...REGION_EMOJI_PART_3,
];
