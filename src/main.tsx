import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './editor/app/App';
import './editor/styles.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
