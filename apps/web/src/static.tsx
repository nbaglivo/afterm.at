import './fonts.ts';
import './styles.css';
import { hydrateStatic } from './StaticPage.tsx';

hydrateStatic(document.getElementById('root')!);
