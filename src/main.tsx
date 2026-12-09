import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { handleBackButton } from '@/services/platform';
import { App } from './App';
import './index.css';

handleBackButton(() => ['', '#', '#/'].includes(location.hash));

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
