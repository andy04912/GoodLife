import '@fontsource-variable/chiron-goround-tc/index.css';
import './styles.css';
import './side.css';
import './note.css';
import './mega.css';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { registerWorker } from './Install.tsx';
import { startPush } from './push.tsx';
import { startSkin } from './skin.ts';
import { start } from './store.ts';
import { fitScreen } from './viewport.ts';

fitScreen();
startSkin();
startPush();
createRoot(document.getElementById('root')!).render(<App />);
void start();
registerWorker();
