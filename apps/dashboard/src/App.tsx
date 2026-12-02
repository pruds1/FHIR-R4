import DashboardIcon from '@mui/icons-material/Dashboard';
import InboxIcon from '@mui/icons-material/Inbox';
import HubIcon from '@mui/icons-material/Hub';
import ReportIcon from '@mui/icons-material/Report';
import CloudIcon from '@mui/icons-material/Cloud';
import MonitorHeartIcon from '@mui/icons-material/MonitorHeart';
import {
  AppBar,
  Box,
  Button,
  Drawer,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Toolbar,
  Typography,
} from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { NavLink, Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { api, AuthUser, getToken, setToken } from './api';
import { DeadLetterPage } from './pages/DeadLetterPage';
import { EpicPage } from './pages/EpicPage';
import { FhirPage } from './pages/FhirPage';
import { LoginPage } from './pages/LoginPage';
import { MessageDetailPage } from './pages/MessageDetailPage';
import { MessagesPage } from './pages/MessagesPage';
import { MonitoringPage } from './pages/MonitoringPage';
import { OverviewPage } from './pages/OverviewPage';

const NAV = [
  { to: '/', label: 'Overview', icon: <DashboardIcon /> },
  { to: '/messages', label: 'Message Explorer', icon: <InboxIcon /> },
  { to: '/fhir', label: 'FHIR Explorer', icon: <HubIcon /> },
  { to: '/dead-letters', label: 'Dead Letter Queue', icon: <ReportIcon /> },
  { to: '/epic', label: 'Epic Integration', icon: <CloudIcon /> },
  { to: '/monitoring', label: 'Monitoring', icon: <MonitorHeartIcon /> },
];

export function App() {
  const token = getToken();
  if (!token) {
    return (
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    );
  }
  return <Shell />;
}

function Shell() {
  const navigate = useNavigate();
  const [open] = useState(true);
  const me = useQuery({
    queryKey: ['me'],
    queryFn: () => api<AuthUser>('/api/v1/auth/me'),
  });

  return (
    <Box sx={{ display: 'flex', minHeight: '100vh' }}>
      <AppBar position="fixed" sx={{ zIndex: (theme) => theme.zIndex.drawer + 1 }}>
        <Toolbar>
          <Typography variant="h6" sx={{ flexGrow: 1 }}>
            HL7 FHIR Integration
          </Typography>
          <Typography variant="body2" sx={{ mr: 2 }}>
            {me.data ? `${me.data.email} · ${me.data.role}` : 'Checking session'}
          </Typography>
          <Button
            color="inherit"
            onClick={() => {
              setToken(null);
              navigate('/login');
            }}
          >
            Sign out
          </Button>
        </Toolbar>
      </AppBar>
      <Drawer
        variant="permanent"
        open={open}
        sx={{
          width: 250,
          flexShrink: 0,
          '& .MuiDrawer-paper': { width: 250, boxSizing: 'border-box' },
        }}
      >
        <Toolbar />
        <List>
          {NAV.map((item) => (
            <ListItemButton key={item.to} component={NavLink} to={item.to} end={item.to === '/'}>
              <ListItemIcon>{item.icon}</ListItemIcon>
              <ListItemText primary={item.label} />
            </ListItemButton>
          ))}
        </List>
      </Drawer>
      <Box component="main" sx={{ flexGrow: 1, p: 3 }}>
        <Toolbar />
        <Routes>
          <Route path="/" element={<OverviewPage />} />
          <Route path="/messages" element={<MessagesPage />} />
          <Route path="/messages/:id" element={<MessageDetailPage />} />
          <Route path="/fhir" element={<FhirPage />} />
          <Route path="/dead-letters" element={<DeadLetterPage />} />
          <Route path="/epic" element={<EpicPage />} />
          <Route path="/monitoring" element={<MonitoringPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Box>
    </Box>
  );
}
