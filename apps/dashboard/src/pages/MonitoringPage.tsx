import { Card, CardContent, Typography } from '@mui/material';
import Grid from '@mui/material/Grid2';
import { useQuery } from '@tanstack/react-query';
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api, Overview, TrendPoint } from '../api';
import { QueryState } from '../states';

interface QueueStatus {
  mode: string;
  redisEnabled: boolean;
  counts: { waiting: number; active: number; delayed: number; failed: number } | null;
  mllpConnections: number;
}

interface Health {
  status: string;
  database?: string;
  fhir?: string;
}

export function MonitoringPage() {
  const trends = useQuery({
    queryKey: ['trends'],
    queryFn: () => api<TrendPoint[]>('/api/v1/monitoring/trends?hours=24'),
    refetchInterval: 15000,
  });
  const queue = useQuery({
    queryKey: ['queue'],
    queryFn: () => api<QueueStatus>('/api/v1/monitoring/queue'),
    refetchInterval: 15000,
  });
  const overview = useQuery({
    queryKey: ['overview'],
    queryFn: () => api<Overview>('/api/v1/monitoring/overview'),
    refetchInterval: 15000,
  });
  const health = useQuery({
    queryKey: ['health'],
    queryFn: () => api<Health>('/health/ready'),
    refetchInterval: 15000,
  });

  return (
    <>
      <Typography variant="h4" gutterBottom>
        Monitoring
      </Typography>
      <QueryState isLoading={trends.isLoading || queue.isLoading || overview.isLoading} error={(trends.error || queue.error || overview.error) as Error | null}>
        <Grid container spacing={2} sx={{ mb: 3 }}>
          <Stat label="Processing mode" value={queue.data?.mode ?? '—'} />
          <Stat label="Queue waiting" value={String(queue.data?.counts?.waiting ?? 0)} />
          <Stat label="Queue delayed" value={String(queue.data?.counts?.delayed ?? 0)} />
          <Stat label="Queue failed jobs" value={String(queue.data?.counts?.failed ?? 0)} />
          <Stat label="MLLP connections" value={String(queue.data?.mllpConnections ?? 0)} />
          <Stat label="Dead letter" value={String(overview.data?.deadLetter ?? 0)} />
          <Stat label="API health" value={health.data ? `${health.data.status} / fhir ${health.data.fhir}` : health.error ? 'unavailable' : 'checking'} />
          <Stat label="Success" value={`${overview.data?.successPercent ?? 0}%`} />
        </Grid>
        {!trends.data?.length ? (
          <Typography color="text.secondary">No hourly activity in the last 24 hours.</Typography>
        ) : (
          <Card>
            <CardContent>
              <Typography variant="h6" gutterBottom>
                Throughput
              </Typography>
              <ResponsiveContainer width="100%" height={320}>
                <LineChart data={trends.data}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="bucket" hide />
                  <YAxis allowDecimals={false} />
                  <Tooltip />
                  <Legend />
                  <Line type="monotone" dataKey="received" stroke="#0E4D6C" />
                  <Line type="monotone" dataKey="completed" stroke="#067647" />
                  <Line type="monotone" dataKey="failed" stroke="#B42318" />
                </LineChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>
        )}
      </QueryState>
    </>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <Grid size={{ xs: 12, sm: 6, md: 3 }}>
      <Card>
        <CardContent>
          <Typography variant="body2" color="text.secondary">
            {label}
          </Typography>
          <Typography variant="h6">{value}</Typography>
        </CardContent>
      </Card>
    </Grid>
  );
}
