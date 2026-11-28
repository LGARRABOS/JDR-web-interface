import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { App } from './App';
import './fonts.css';
import './index.css';
import { readActAsFromUrl } from '@/core/auth/actAs';
import { registerServiceWorker } from './serviceWorker';

readActAsFromUrl();
registerServiceWorker();

const rootElement = document.getElementById('root');

if (rootElement) {
  const root = ReactDOM.createRoot(rootElement);
  root.render(
    <React.StrictMode>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </React.StrictMode>
  );
}
