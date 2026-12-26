import React from 'react';
import ReactDOM from 'react-dom/client';
import { registerVitePreloadRecovery } from '@/utils/lazyRetry';
import App from './App';
import './index.css';

registerVitePreloadRecovery();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
