import { Alert, Box, Button, Table, TableBody, TableCell, TableHead, TableRow, TextField, Typography } from '@mui/material';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api, EpicActivity, EpicStatus } from '../api';
import { formatWhen } from '../format';
import { QueryState } from '../states';

export function EpicPage() {
  const client = useQueryClient();
  const [patientId, setPatientId] = useState('e1001');
  const [notice, setNotice] = useState('');
  const status = useQuery({
    queryKey: ['epic-status'],
    queryFn: () => api<EpicStatus>('/api/v1/epic/status'),
  });
  const activity = useQuery({
    queryKey: ['epic-activity'],
    queryFn: () => api<{ items: EpicActivity[] }>('/api/v1/epic/activity'),
  });
  const retrieve = useMutation({
    mutationFn: async (kind: 'patient' | 'observations') => {
      const path = kind === 'patient' ? `/api/v1/epic/patients/${encodeURIComponent(patientId)}` : `/api/v1/epic/patients/${encodeURIComponent(patientId)}/observations`;
      return api(path, { method: 'POST' });
    },
    onSuccess: async (_data, kind) => {
      setNotice(kind === 'patient' ? 'Patient retrieved from the configured Epic endpoint.' : 'Observation pages retrieved.');
      await client.invalidateQueries({ queryKey: ['epic-activity'] });
    },
    onError: (error: Error) => setNotice(error.message),
  });

  return (
    <>
      <Typography variant="h4" gutterBottom>
        Epic on FHIR
      </Typography>
      <QueryState isLoading={status.isLoading} error={status.error as Error | null}>
        {status.data ? (
          <Alert severity={status.data.authenticated ? 'success' : status.data.configured ? 'warning' : 'info'} sx={{ mb: 2 }}>
            Mode {status.data.mode}. {status.data.configured ? 'Client is configured.' : 'Client is not configured. Point EPIC_* at the local mock or a sandbox application.'}{' '}
            {status.data.authenticated ? 'Token acquired.' : 'Not authenticated.'} {status.data.error ?? ''}
          </Alert>
        ) : null}
        <Box sx={{ display: 'flex', gap: 2, mb: 2, flexWrap: 'wrap' }}>
          <TextField label="Epic patient id" value={patientId} onChange={(event) => setPatientId(event.target.value)} />
          <Button variant="contained" disabled={retrieve.isPending || !patientId} onClick={() => retrieve.mutate('patient')}>
            Retrieve patient
          </Button>
          <Button variant="outlined" disabled={retrieve.isPending || !patientId} onClick={() => retrieve.mutate('observations')}>
            Retrieve observations
          </Button>
        </Box>
        {notice ? <Alert sx={{ mb: 2 }}>{notice}</Alert> : null}
        <Typography variant="h6" gutterBottom>
          Retrieval activity
        </Typography>
        <QueryState isLoading={activity.isLoading} error={activity.error as Error | null} empty={activity.data?.items.length === 0}>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>When</TableCell>
                <TableCell>Resource</TableCell>
                <TableCell>Id</TableCell>
                <TableCell>Status</TableCell>
                <TableCell>Detail</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {activity.data?.items.map((item) => (
                <TableRow key={item.id}>
                  <TableCell>{formatWhen(item.createdAt)}</TableCell>
                  <TableCell>{item.resourceType}</TableCell>
                  <TableCell>{item.epicId}</TableCell>
                  <TableCell>{item.status}</TableCell>
                  <TableCell>{item.detail}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </QueryState>
      </QueryState>
    </>
  );
}
