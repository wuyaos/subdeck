export interface RegionEmojiEntry {
  readonly flag: string;
  readonly allowCN?: boolean;
  readonly zh: string;
  readonly en: string;
}

export interface SpecialEmojiRule {
  readonly id: string;
  readonly tier: 0 | '2b' | 4 | 5 | 6;
  readonly pattern: string;
  readonly flags: 'u' | 'iu';
  readonly emoji: string;
}

export interface RegexSpec {
  readonly pattern: string;
  readonly flags: 'u' | 'iu';
}

export interface RenameRegexSpec extends RegexSpec {
  readonly replace: string;
}
