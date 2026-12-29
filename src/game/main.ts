import '@fontsource/sora/latin-600.css';
import '@fontsource/sora/latin-800.css';
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-600.css';
import '@fontsource/ibm-plex-mono/latin-400.css';
import '@fontsource/ibm-plex-mono/latin-500.css';
import '@fontsource/ibm-plex-mono/latin-600.css';
import { report } from '../report';
import { startGame } from './game';

document.getElementById('load-retry')!.onclick = () => location.reload();
startGame().catch(report('Game'));
