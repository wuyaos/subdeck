/**
 * UI 基础组件聚合门面：实现按职责分片在 `./ButtonCard` / `./FormControls` / `./ModalDrawer`。
 * 此文件仅做聚合重导出，保持既有调用方 `from '@/components/ui/Primitives'` 零改动。
 */

export type { ButtonProps } from './ButtonCard';
export { Badge, Button, Card, EmptyState } from './ButtonCard';
export { ChipInput, FieldLabel, Input, Select, Switch, Textarea } from './FormControls';
export { Modal } from './ModalDrawer';
