import { Alert, Box, CircularProgress, Typography } from '@mui/material';
import { ReactNode } from 'react';

export function LoadingState({ label = 'Loading' }: { label?: string }) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, py: 4 }}>
      <CircularProgress size={22} />
      <Typography color="text.secondary">{label}</Typography>
    </Box>
  );
}

export function ErrorState({ message }: { message: string }) {
  return <Alert severity="error">{message}</Alert>;
}

export function EmptyState({ title, detail }: { title: string; detail: string }) {
  return (
    <Box sx={{ py: 4 }}>
      <Typography variant="h6">{title}</Typography>
      <Typography color="text.secondary">{detail}</Typography>
    </Box>
  );
}

export function QueryState({
  isLoading,
  error,
  empty,
  children,
}: {
  isLoading: boolean;
  error: Error | null;
  empty?: boolean;
  children: ReactNode;
}) {
  if (isLoading) {
    return <LoadingState />;
  }
  if (error) {
    return <ErrorState message={error.message} />;
  }
  if (empty) {
    return <EmptyState title="Nothing to show yet" detail="This view fills in as the integration engine processes messages." />;
  }
  return <>{children}</>;
}
