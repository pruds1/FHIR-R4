import { Alert, Box, Button, Paper, TextField, Typography } from '@mui/material';
import { FormEvent, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, setToken } from '../api';

export function LoginPage() {
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError('');
    try {
      const result = await api<{ accessToken: string }>('/api/v1/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      setToken(result.accessToken);
      navigate('/');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Sign-in failed');
    } finally {
      setPending(false);
    }
  }

  return (
    <Box sx={{ minHeight: '100vh', display: 'grid', placeItems: 'center', px: 2 }}>
      <Paper sx={{ p: 4, width: '100%', maxWidth: 420 }} component="form" onSubmit={submit}>
        <Typography variant="h5" gutterBottom>
          Integration console
        </Typography>
        <Typography color="text.secondary" sx={{ mb: 2 }}>
          Sign in with an account provisioned for this environment. Credentials are never stored in the browser beyond the session token.
        </Typography>
        {error ? <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert> : null}
        <TextField label="Email" type="email" fullWidth required margin="normal" value={email} onChange={(event) => setEmail(event.target.value)} />
        <TextField label="Password" type="password" fullWidth required margin="normal" value={password} onChange={(event) => setPassword(event.target.value)} />
        <Button type="submit" variant="contained" fullWidth sx={{ mt: 2 }} disabled={pending}>
          {pending ? 'Signing in' : 'Sign in'}
        </Button>
      </Paper>
    </Box>
  );
}
