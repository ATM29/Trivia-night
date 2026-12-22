import '@fontsource/chonburi/latin.css';
import '@fontsource/chonburi/latin-ext.css';
import '@fontsource-variable/commissioner/wght.css';
import './arabic.css';
import './styles.css';
import { createRoot } from 'react-dom/client';
import { App } from './App';

// The title is enormous, so wait a moment for its typeface instead of letting it jump.
const fonts = Promise.all([document.fonts.load('80px Chonburi'), document.fonts.load('500 17px "Commissioner Variable"')]);
const patience = new Promise((done) => setTimeout(done, 1500));
void Promise.race([fonts, patience]).catch(() => { /* fall back to system type */ }).then(() => {
  createRoot(document.getElementById('root')!).render(<App />);
});
