import {
  hasBuiltinUpstreamChanged,
  resolveEffectiveTemplateIrJson,
  type TemplateRow,
} from '@subdeck/db';
import { type TemplateIRv1, TemplateIRv1Schema } from '@subdeck/shared/ir';
import type { TemplateDetailDto, TemplateSummaryDto } from '@subdeck/shared/models';

export function parseTemplateIr(irJson: string): TemplateIRv1 {
  return TemplateIRv1Schema.parse(JSON.parse(irJson));
}

export function toTemplateSummary(
  row: TemplateRow,
  refCount: number,
  ir?: TemplateIRv1,
  upstreamChanged = false,
): TemplateSummaryDto {
  const parsedIr = ir ?? parseTemplateIr(resolveEffectiveTemplateIrJson(row));
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    isBuiltin: row.isBuiltin === 1,
    isModified: row.overrideIrJson !== null,
    upstreamChanged,
    presetKey: row.presetKey,
    schemaVersion: 1,
    revision: row.revision,
    groupCount: parsedIr.groups.length,
    ruleSetCount: parsedIr.ruleSets.length,
    referencingProfileCount: refCount,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export async function toTemplateSummaryAsync(
  row: TemplateRow,
  refCount: number,
  ir?: TemplateIRv1,
): Promise<TemplateSummaryDto> {
  const upstreamChanged = await hasBuiltinUpstreamChanged(row);
  return toTemplateSummary(row, refCount, ir, upstreamChanged);
}

export function toTemplateDetail(
  row: TemplateRow,
  refCount: number,
  upstreamChanged = false,
): TemplateDetailDto {
  const ir = parseTemplateIr(resolveEffectiveTemplateIrJson(row));
  const officialIr =
    row.isBuiltin === 1 && row.overrideIrJson !== null ? parseTemplateIr(row.irJson) : undefined;
  return {
    ...toTemplateSummary(row, refCount, ir, upstreamChanged),
    ir,
    ...(officialIr ? { officialIr } : {}),
  };
}

export async function toTemplateDetailAsync(
  row: TemplateRow,
  refCount: number,
): Promise<TemplateDetailDto> {
  const upstreamChanged = await hasBuiltinUpstreamChanged(row);
  return toTemplateDetail(row, refCount, upstreamChanged);
}
