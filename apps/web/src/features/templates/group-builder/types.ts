import type { GroupMemberRef } from '@subdeck/shared';

export type StaticMemberRef = Exclude<GroupMemberRef, { kind: 'dynamic' }>;

export type MemberSegment =
  | { kind: 'static-run'; items: Array<{ member: StaticMemberRef; index: number }> }
  | { kind: 'dynamic'; member: Extract<GroupMemberRef, { kind: 'dynamic' }>; index: number };
