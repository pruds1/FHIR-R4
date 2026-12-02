import { Button, Table, TableBody, TableCell, TableHead, TableRow, Typography } from '@mui/material';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, DeadLetterItem } from '../api';
import { formatWhen } from '../format';
import { QueryState } from '../states';
import { StatusChip } from './StatusChip';

export function DeadLetterPage() {
  const client = useQueryClient();
  const query = useQuery({
    queryKey: ['dead-letters'],
    queryFn: () => api<{ items: DeadLetterItem[] }>('/api/v1/dead-letters'),
  });
  const replay = useMutation({
    mutationFn: (messageId: string) => api(`/api/v1/dead-letters/${messageId}/replay`, { method: 'POST' }),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ['dead-letters'] });
    },
  });

  return (
    <>
      <Typography variant="h4" gutterBottom>
        Dead letter queue
      </Typography>
      {replay.error ? <Typography color="error">{(replay.error as Error).message}</Typography> : null}
      <QueryState isLoading={query.isLoading} error={query.error as Error | null} empty={query.data?.items.length === 0}>
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell>Control ID</TableCell>
              <TableCell>Reason</TableCell>
              <TableCell>Class</TableCell>
              <TableCell>Retries</TableCell>
              <TableCell>When</TableCell>
              <TableCell>Status</TableCell>
              <TableCell />
            </TableRow>
          </TableHead>
          <TableBody>
            {query.data?.items.map((item) => (
              <TableRow key={item.id}>
                <TableCell>{item.message?.messageControlId ?? item.messageId}</TableCell>
                <TableCell>{item.reason}</TableCell>
                <TableCell>{item.errorClass}</TableCell>
                <TableCell>{item.retryCount}</TableCell>
                <TableCell>{formatWhen(item.createdAt)}</TableCell>
                <TableCell>{item.message ? <StatusChip status={item.message.status} /> : '—'}</TableCell>
                <TableCell>
                  <Button size="small" onClick={() => replay.mutate(item.messageId)} disabled={replay.isPending}>
                    Replay
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </QueryState>
    </>
  );
}
