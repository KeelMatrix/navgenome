import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './styles.css';

// A reload opens the Garage, even if the old document was scrolled deep into an experiment.
// Workspace navigation restores its own focus and position.
window.history.scrollRestoration = 'manual';

ReactDOM.createRoot(document.getElementById('root')!).render(<React.StrictMode><App /></React.StrictMode>);
