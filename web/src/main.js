// The Glow-Up site: one page per hash route. Pages live in ./pages.
import '@fontsource/instrument-serif/latin-400.css';
import '@fontsource/instrument-serif/latin-400-italic.css';
import '@fontsource-variable/geist/wght.css';
import '@fontsource-variable/geist-mono/wght.css';
import './style.css';
import { home } from './pages/home.js';
import { jobPage, stopFollowing } from './pages/job.js';
import { ledger } from './pages/ledger.js';
import { profilePage, agentsPage } from './pages/profiles.js';

function route() {
  stopFollowing();
  const [, page, id] = location.hash.split('/');
  if (page === 'job' && id) return jobPage(id);
  if (page === 'ledger') return ledger();
  if (page === 'agents') return agentsPage();
  if (page === 'profile' && id) return profilePage(decodeURIComponent(id));
  // #/check/name.eth opens the home page and runs the free check on that name.
  if (page === 'check' && id) return home(decodeURIComponent(id));
  if (page === 'intro') history.replaceState(null, '', '#/');
  home();
  // The 3D intro is its own chunk, so the other pages never load Three.js.
  if (shouldShowIntro(page)) import('./intro.js').then((m) => m.showIntro()).catch(() => {});
}

function shouldShowIntro(page) {
  if (page === 'intro') return true;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
  try { return !sessionStorage.getItem('glowup-intro-seen'); } catch { return true; }
}
window.addEventListener('hashchange', route);
route();
