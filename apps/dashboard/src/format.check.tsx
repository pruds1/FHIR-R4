import { renderToStaticMarkup } from 'react-dom/server';
import { formatDuration, statusColor } from './format';
import { StatusChip } from './pages/StatusChip';

function assertEqual(actual: unknown, expected: unknown, label: string): void {
  if (actual !== expected) {
    throw new Error(`${label}: expected ${String(expected)} but got ${String(actual)}`);
  }
}

assertEqual(formatDuration(null), '—', 'empty duration');
assertEqual(formatDuration(240), '240 ms', 'millisecond duration');
assertEqual(formatDuration(1500), '1.5 s', 'second duration');
assertEqual(statusColor('DEAD_LETTER'), 'error', 'dead letter color');
assertEqual(statusColor('COMPLETED'), 'success', 'completed color');

const html = renderToStaticMarkup(<StatusChip status="COMPLETED" />);
if (!html.includes('COMPLETED')) {
  throw new Error(`status chip did not render the status: ${html}`);
}

console.log('dashboard checks passed');
