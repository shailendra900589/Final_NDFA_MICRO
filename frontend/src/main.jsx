import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './styles/app-overrides.css';

window.addEventListener('vite:preloadError', (event) => {
  const key = 'nd_chunk_reload_at';
  const last = Number(sessionStorage.getItem(key) || 0);
  if (Date.now() - last > 10000) {
    sessionStorage.setItem(key, String(Date.now()));
    event.preventDefault();
    window.location.reload();
  }
});

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
