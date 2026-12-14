import type { ComponentProps } from 'react';
import {
  // eslint-disable-next-line no-restricted-imports -- color="info" / label プロップが @nagiyu/ui Chip 未対応のため保留 (Issue #2900 Phase 2 以降で置換予定)
  Chip,
} from '@mui/material';
import type { ErrorSeverity } from '@nagiyu/common';

type ChipStyle = Pick<ComponentProps<typeof Chip>, 'color' | 'variant'>;

// error と critical を色だけで見分けられるよう、error は枠線、critical は塗りにする
const SEVERITY_STYLES: Record<ErrorSeverity, ChipStyle> = {
  info: { color: 'info', variant: 'filled' },
  warning: { color: 'warning', variant: 'filled' },
  error: { color: 'error', variant: 'outlined' },
  critical: { color: 'error', variant: 'filled' },
};

export default function SeverityChip({ severity }: { severity: ErrorSeverity }) {
  const { color, variant } = SEVERITY_STYLES[severity];
  return <Chip label={severity} size="small" color={color} variant={variant} />;
}
