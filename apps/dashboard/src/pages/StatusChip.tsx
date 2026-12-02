import { Chip } from '@mui/material';
import { statusColor } from '../format';

export function StatusChip({ status }: { status: string }) {
  const color = statusColor(status);
  return <Chip size="small" label={status} color={color === 'default' ? 'default' : color} />;
}
