import '@fontsource/sora/latin-600.css';
import '@fontsource/sora/latin-800.css';
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-600.css';
import '../style.css';
import './game.css';
import { report } from '../report';
import { startGame } from './game';

startGame().catch(report('Game'));
