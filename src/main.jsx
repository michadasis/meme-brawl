import './style.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { rejoinAfterReload } from './room.js';
import { App } from './ui/App.jsx';

rejoinAfterReload();

createRoot(document.getElementById('app')).render(<StrictMode><App /></StrictMode>);
