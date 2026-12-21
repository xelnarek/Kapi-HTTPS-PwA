import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary, registerSafeGlobalErrorHandlers } from './components/ErrorBoundary.tsx';
import './index.css';

registerSafeGlobalErrorHandlers();

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary scope="APP">
    <App />
  </ErrorBoundary>,
);
