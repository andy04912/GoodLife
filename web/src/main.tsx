import '@fontsource-variable/chiron-goround-tc/index.css';
import './styles.css';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { registerWorker } from './Install.tsx';
import { start } from './store.ts';
import { fitScreen } from './viewport.ts';

fitScreen();
createRoot(document.getElementById('root')!).render(<App />);
void start();
registerWorker();
