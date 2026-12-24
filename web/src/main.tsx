import '@fontsource-variable/noto-sans-tc/index.css';
import '@fontsource-variable/outfit/index.css';
import './styles.css';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { start } from './store.ts';

createRoot(document.getElementById('root')!).render(<App />);
void start();
