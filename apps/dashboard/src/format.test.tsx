import { render, screen } from '@testing-library/react';
import { Chip } from '@mui/material';
import { describe, expect, it } from 'vitest';
import { formatDuration, statusColor } from './format';

function StatusChip({ status }: { status: string }) {
  return <Chip label={status} color={statusColor(status)} />;
}

describe('dashboard formatting', () => {
  it('formats processing time from the API', () => {
    expect(formatDuration(null)).toBe('—');
    expect(formatDuration(240)).toBe('240 ms');
    expect(formatDuration(1500)).toBe('1.5 s');
  });

  it('renders a status chip from a live status value', () => {
    render(<StatusChip status="COMPLETED" />);
    expect(screen.getByText('COMPLETED')).toBeTruthy();
    expect(statusColor('DEAD_LETTER')).toBe('error');
  });
});
