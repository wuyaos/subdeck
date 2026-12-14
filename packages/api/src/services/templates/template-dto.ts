import type { TemplateRow } from '@subdeck/db';
import { type TemplateIRv1, TemplateIRv1Schema } from '@subdeck/shared/ir';
import type { TemplateDetailDto, TemplateSummaryDto } from '@subdeck/shared/models';

export function parseTemplateIr(irJson: string): TemplateIRv1 {
  return TemplateIRv1Schema.parse(JSON.parse(irJson));
}

export function toTemplateSummary(
  row: TemplateRow,
  refCount: number,
  ir?: TemplateIRv1,
): TemplateSummaryDto {
  const parsedIr = ir ?? parseTemplateIr(row.irJson);
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    isBuiltin: row.isBuiltin === 1,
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

export function toTemplateDetail(row: TemplateRow, refCount: number): TemplateDetailDto {
  const ir = parseTemplateIr(row.irJson);
  return {
    ...toTemplateSummary(row, refCount, ir),
    ir,
  };
}
