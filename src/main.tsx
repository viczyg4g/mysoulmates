import {createRoot} from 'react-dom/client';
import {QueryClientProvider} from '@tanstack/react-query';
import App from './App.tsx';
import {queryClient} from './lib/queryClient';
import { registerServiceWorker } from './lib/pwa';
import { initTheme } from './lib/theme';
import './index.css';

// Apply the saved theme before React paints (index.html also seeds it earlier,
// so this only covers the case where that inline script could not run).
initTheme();

createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={queryClient}>
    <App />
  </QueryClientProvider>
);

// Makes the site installable and keeps repeat visits fast.
registerServiceWorker();
