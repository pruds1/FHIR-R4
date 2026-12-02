import { Card, CardContent, Typography } from '@mui/material';
import Grid from '@mui/material/Grid2';
import { useQuery } from '@tanstack/react-query';
import { api, Overview } from '../api';
import { formatDuration, formatWhen } from '../format';
import { QueryState } from '../states';
import { StatusChip } from './StatusChip';

export function OverviewPage() {
  const query = useQuery({
    queryKey: ['overview'],
    queryFn: () => api<Overview>('/api/v1/monitoring/overview'),
    refetchInterval: 10000,
  });
  const data = query.data;
  const cards = data
    ? [
        ['Messages received', String(data.total)],
        ['Successfully processed', String(data.completed)],
        ['Failed', String(data.failed)],
        ['Awaiting processing', String(data.awaiting)],
        ['Dead letter', String(data.deadLetter)],
        ['Success', `${data.successPercent}%`],
        ['Average processing time', formatDuration(data.averageProcessingTimeMs)],
      ]
    : [];

  return (
    <>
      <Typography variant="h4" gutterBottom>
        Overview
      </Typography>
      <QueryState isLoading={query.isLoading} error={query.error as Error | null}>
        <Grid container spacing={2}>
          {cards.map(([label, value]) => (
            <Grid key={label} size={{ xs: 12, sm: 6, md: 3 }}>
              <Card>
                <CardContent>
                  <Typography color="text.secondary" variant="body2">
                    {label}
                  </Typography>
                  <Typography variant="h5">{value}</Typography>
                </CardContent>
              </Card>
            </Grid>
          ))}
        </Grid>
        <Typography variant="h6" sx={{ mt: 3, mb: 1 }}>
          Recent activity
        </Typography>
        {!data?.recent.length ? (
          <Typography color="text.secondary">No messages have been stored yet.</Typography>
        ) : (
          data.recent.map((item) => (
            <Card key={item.id} sx={{ mb: 1 }}>
              <CardContent sx={{ display: 'flex', justifyContent: 'space-between', gap: 2, alignItems: 'center' }}>
                <div>
                  <Typography>{item.messageControlId}</Typography>
                  <Typography variant="body2" color="text.secondary">
                    {item.messageType} · {item.sendingFacility} · {formatWhen(item.receivedAt)}
                  </Typography>
                </div>
                <StatusChip status={item.status} />
              </CardContent>
            </Card>
          ))
        )}
      </QueryState>
    </>
  );
}
