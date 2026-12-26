import React from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '../../src/App.tsx';
import { state } from './drive.js';
import { createSimulationFetch } from './fetch.js';
import '../../src/index.css';

window.simulation = state;
window.fetch = createSimulationFetch(state, location.origin);

createRoot(document.getElementById('root')).render(<App />);
