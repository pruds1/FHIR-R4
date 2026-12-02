import { Box, MenuItem, Table, TableBody, TableCell, TableHead, TableRow, TextField } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, MessageSummary } from '../api';
import { formatDuration, formatWhen } from '../format';
import { QueryState } from '../states';
import { StatusChip } from './StatusChip';

const STATUSES = ['', 'RECEIVED', 'VALIDATED', 'SUBMITTING', 'COMPLETED', 'FAILED', 'RETRYING', 'DEAD_LETTER'];

export function MessagesPage() {
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [messageType, setMessageType] = useState('');
  const query = useQuery({
    queryKey: ['messages', q, status, messageType],
    queryFn: () => {
      const params = new URLSearchParams({ page: '1', pageSize: '50' });
      if (q) params.set('q', q);
      if (status) params.set('status', status);
      if (messageType) params.set('messageType', messageType);
      return api<{ items: MessageSummary[]; total: number }>(`/api/v1/messages?${params.toString()}`);
    },
  });

  return (
    <>
      <Box sx={{ display: 'flex', gap: 2, mb: 2, flexWrap: 'wrap' }}>
        <TextField label="Search control ID, facility, or patient" value={q} onChange={(event) => setQ(event.target.value)} sx={{ minWidth: 320 }} />
        <TextField select label="Status" value={status} onChange={(event) => setStatus(event.target.value)} sx={{ minWidth: 180 }}>
          {STATUSES.map((item) => (
            <MenuItem key={item || 'all'} value={item}>
              {item || 'All statuses'}
            </MenuItem>
          ))}
        </TextField>
        <TextField label="Message type" placeholder="ADT^A01" value={messageType} onChange={(event) => setMessageType(event.target.value)} />
      </Box>
      <QueryState isLoading={query.isLoading} error={query.error as Error | null} empty={query.data?.items.length === 0}>
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell>Control ID</TableCell>
              <TableCell>Type</TableCell>
              <TableCell>Source</TableCell>
              <TableCell>Patient</TableCell>
              <TableCell>Received</TableCell>
              <TableCell>Status</TableCell>
              <TableCell>Duration</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {query.data?.items.map((item) => (
              <TableRow key={item.id} hover>
                <TableCell>
                  <Link to={`/messages/${item.id}`}>{item.messageControlId}</Link>
                </TableCell>
                <TableCell>{item.messageType}</TableCell>
                <TableCell>{item.sendingApplication || item.source}</TableCell>
                <TableCell>{item.patientIdentifier || '—'}</TableCell>
                <TableCell>{formatWhen(item.receivedAt)}</TableCell>
                <TableCell>
                  <StatusChip status={item.status} />
                </TableCell>
                <TableCell>{formatDuration(item.processingTimeMs)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </QueryState>
    </>
  );
}
