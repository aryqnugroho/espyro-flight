import '@fontsource/sora/latin-600.css';
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-600.css';
import '../style.css';
import './hangar.css';
import { report } from '../report';
import { startHangar } from './hangar';

startHangar().catch(report('Pesawat'));
