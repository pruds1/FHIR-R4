import { Alert, Button, Paper, Typography } from '@mui/material';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { api, MessageDetail } from '../api';
import { formatWhen } from '../format';
import { QueryState } from '../states';
import { StatusChip } from './StatusChip';

export function MessageDetailPage() {
  const { id = '' } = useParams();
  const client = useQueryClient();
  const [notice, setNotice] = useState('');
  const query = useQuery({
    queryKey: ['message', id],
    queryFn: () => api<MessageDetail>(`/api/v1/messages/${id}`),
  });
  const replay = useMutation({
    mutationFn: () => api(`/api/v1/messages/${id}/replay`, { method: 'POST' }),
    onSuccess: async () => {
      setNotice('Replay requested. The message stays incomplete until the FHIR transaction succeeds.');
      await client.invalidateQueries({ queryKey: ['message', id] });
    },
    onError: (error: Error) => setNotice(error.message),
  });
  const message = query.data;

  return (
    <QueryState isLoading={query.isLoading} error={query.error as Error | null}>
      {message ? (
        <>
          <Typography variant="h4" gutterBottom>
            {message.messageControlId}
          </Typography>
          <StatusChip status={message.status} />
          <Typography sx={{ mt: 1 }} color="text.secondary">
            {message.messageType} from {message.sendingApplication} / {message.sendingFacility}. Patient identifier {message.patientIdentifier || 'not present'}.
          </Typography>
          {message.errorMessage ? <Alert severity="error" sx={{ mt: 2 }}>{message.errorMessage}</Alert> : null}
          {notice ? <Alert severity="info" sx={{ mt: 2 }}>{notice}</Alert> : null}
          <Button sx={{ mt: 2 }} variant="outlined" disabled={replay.isPending} onClick={() => replay.mutate()}>
            Replay
          </Button>
          <Section title="Processing timeline" body={message.events.map((event) => `${formatWhen(event.createdAt)}  ${event.status}  ${event.detail ?? ''}`).join('\n') || 'No events'} />
          <Section title="Validation" body={JSON.stringify(message.validation ?? null, null, 2)} />
          <Section title="Original HL7" body={message.rawMessage ?? 'Hidden for this role. Operators and administrators can view the original message.'} />
          <Section title="Parsed segments" body={JSON.stringify(message.parsed ?? null, null, 2)} />
          <Section title="ACK / NACK" body={message.ackMessage ?? 'Hidden for this role.'} />
          <Section title="FHIR transformation" body={JSON.stringify(message.fhirBundle ?? null, null, 2)} />
          <Section title="HAPI response" body={JSON.stringify(message.hapiResponse ?? null, null, 2)} />
        </>
      ) : null}
    </QueryState>
  );
}

function Section({ title, body }: { title: string; body: string }) {
  return (
    <Paper sx={{ p: 2, mt: 2 }}>
      <Typography variant="h6">{title}</Typography>
      <Typography component="pre" sx={{ whiteSpace: 'pre-wrap', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: 13 }}>
        {body}
      </Typography>
    </Paper>
  );
}
