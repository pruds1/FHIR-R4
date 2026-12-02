import { createTheme } from '@mui/material/styles';

export const theme = createTheme({
  palette: {
    primary: { main: '#0E4D6C' },
    secondary: { main: '#0E7C7B' },
    background: { default: '#F3F6F8', paper: '#FFFFFF' },
    error: { main: '#B42318' },
    success: { main: '#067647' },
    warning: { main: '#B54708' },
  },
  typography: {
    fontFamily: '"Segoe UI", "Helvetica Neue", Arial, sans-serif',
    h4: { fontWeight: 650 },
    h6: { fontWeight: 650 },
  },
  shape: { borderRadius: 10 },
});
