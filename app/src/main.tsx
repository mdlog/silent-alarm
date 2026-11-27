import './polyfill';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
// Fonts ship with the app: the demo never waits on a font CDN.
import '@fontsource-variable/dm-sans';
import '@fontsource-variable/newsreader/opsz.css';
import '@fontsource-variable/newsreader/opsz-italic.css';
import '@fontsource/dm-mono/400.css';
import '@fontsource/dm-mono/500.css';
import { App } from './App';
import './styles.css';
import './app.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
