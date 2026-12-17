import { MantineProvider } from '@mantine/core';
import '@mantine/core/styles.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.js';
import './theme/calcite.css';
import { CALCITE_THEME } from './theme/calciteTheme.js';

const rootEl = document.getElementById('root');
if (!rootEl) {
  throw new Error('Root element #root not found');
}

createRoot(rootEl).render(
  <StrictMode>
    <MantineProvider theme={CALCITE_THEME} defaultColorScheme="auto">
      <App />
    </MantineProvider>
  </StrictMode>,
);
