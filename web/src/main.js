// The Glow-Up site: one page per hash route. Pages live in ./pages.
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
  return home();
}
window.addEventListener('hashchange', route);
route();
