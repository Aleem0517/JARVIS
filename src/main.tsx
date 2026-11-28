import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './styles.css';
import './stage2.css';
import './stage3.css';
import './stage4.css';
import './stage5.css';
import './stage6.css';

const container = document.getElementById('root');

if (!container) {
  throw new Error('JARVIS root container #root is missing from index.html');
}

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
