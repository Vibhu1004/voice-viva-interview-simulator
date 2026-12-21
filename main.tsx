import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';

// StrictMode is intentionally not used: it double-mounts effects in dev, which would open two voice sessions.
ReactDOM.createRoot(document.getElementById('root')!).render(<App />);
