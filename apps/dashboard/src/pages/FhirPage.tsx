import { Alert, Box, MenuItem, Table, TableBody, TableCell, TableHead, TableRow, TextField, Typography } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../api';
import { bundleEntries } from '../format';
import { QueryState } from '../states';

interface Connectivity {
  connected: boolean;
  status: number;
  fhirVersion?: string;
  software?: string;
}

export function FhirPage() {
  const [resourceType, setResourceType] = useState('Patient');
  const [patient, setPatient] = useState('');
  const [identifier, setIdentifier] = useState('');
  const [name, setName] = useState('');
  const connectivity = useQuery({
    queryKey: ['fhir-connectivity'],
    queryFn: () => api<Connectivity>('/api/v1/fhir/connectivity'),
    retry: false,
  });
  const search = useQuery({
    queryKey: ['fhir-search', resourceType, patient, identifier, name],
    queryFn: () => {
      const params = new URLSearchParams();
      if (patient) params.set('patient', patient);
      if (identifier) params.set('identifier', identifier);
      if (name) params.set('name', name);
      return api<unknown>(`/api/v1/fhir/${resourceType}?${params.toString()}`);
    },
    enabled: connectivity.data?.connected === true,
  });
  const rows = bundleEntries(search.data);

  return (
    <>
      <Typography variant="h4" gutterBottom>
        FHIR Explorer
      </Typography>
      <QueryState isLoading={connectivity.isLoading} error={connectivity.error as Error | null}>
        <Alert severity={connectivity.data?.connected ? 'success' : 'warning'} sx={{ mb: 2 }}>
          {connectivity.data?.connected
            ? `Connected to ${connectivity.data.software ?? 'FHIR server'} (${connectivity.data.fhirVersion ?? 'version unknown'})`
            : 'The FHIR server did not answer a metadata request.'}
        </Alert>
        <Box sx={{ display: 'flex', gap: 2, mb: 2, flexWrap: 'wrap' }}>
          <TextField select label="Resource" value={resourceType} onChange={(event) => setResourceType(event.target.value)}>
            {['Patient', 'Encounter', 'Observation'].map((item) => (
              <MenuItem key={item} value={item}>
                {item}
              </MenuItem>
            ))}
          </TextField>
          <TextField label="Patient reference" value={patient} onChange={(event) => setPatient(event.target.value)} />
          <TextField label="Identifier" value={identifier} onChange={(event) => setIdentifier(event.target.value)} />
          <TextField label="Name" value={name} onChange={(event) => setName(event.target.value)} disabled={resourceType !== 'Patient'} />
        </Box>
        <QueryState isLoading={search.isLoading} error={search.error as Error | null} empty={rows.length === 0}>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Resource</TableCell>
                <TableCell>Identifier</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.map((row, index) => (
                <TableRow key={`${row.resourceType}-${row.id ?? index}`}>
                  <TableCell>{row.resourceType}</TableCell>
                  <TableCell>{row.id || 'conditional id not returned'}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </QueryState>
      </QueryState>
    </>
  );
}
