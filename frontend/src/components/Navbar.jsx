import { useEffect, useState } from 'react';

const sections = [
  {
    label: 'Network',
    links: [
      ['overview-heading', 'Overview'],
      ['search-heading', 'Station lookup'],
      ['analytics-heading', 'Congestion analytics'],
      ['comparison-heading', 'Station comparison'],
    ],
  },
  {
    label: 'Live travel',
    requiresLive: true,
    links: [
      ['train-status-heading', 'Train status'],
      ['station-board-heading', 'Live station board'],
      ['my-journeys-heading', 'My journeys'],
      ['journey-history-heading', 'Journey history'],
    ],
  },
];

export default function Navbar({ darkMode, setDarkMode, trainStatusEnabled }) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [active, setActive] = useState(() => window.location.hash.slice(1) || 'overview-heading');
  const closeMenu = () => setMobileOpen(false);

  useEffect(() => {
    function syncLocation() { setActive(window.location.hash.slice(1) || 'overview-heading'); }
    window.addEventListener('hashchange', syncLocation);
    return () => window.removeEventListener('hashchange', syncLocation);
  }, []);

  return <header className="site-nav dashboard-navigation">
    <div className="nav-inner">
      <a className="brand" href="#main-content" onClick={closeMenu}>
        <span className="brand-mark" aria-hidden="true">RW</span>
        <strong>RailWatch</strong>
      </a>
      <div className="nav-actions">
        <button className="icon-button" type="button" onClick={() => setDarkMode(!darkMode)}
          aria-label={darkMode ? 'Switch to light theme' : 'Switch to dark theme'}>
          <span aria-hidden="true">{darkMode ? '☼' : '◐'}</span>
        </button>
        <button className="menu-button" type="button" onClick={() => setMobileOpen(!mobileOpen)}
          aria-expanded={mobileOpen} aria-controls="dashboard-navigation-links"
          aria-label={mobileOpen ? 'Close menu' : 'Open menu'}>
          <span aria-hidden="true">{mobileOpen ? '×' : '☰'}</span>
        </button>
      </div>
    </div>
    <nav id="dashboard-navigation-links" className={`dashboard-section-links${mobileOpen ? ' is-open' : ''}`} aria-label="Dashboard sections">
      {sections.filter(({ requiresLive }) => !requiresLive || trainStatusEnabled).map(({ label, links }) =>
        <div className="dashboard-nav-group" key={label}>
          <p>{label}</p>
          {links.map(([id, title]) => <a key={id} href={`#${id}`}
            aria-current={active === id ? 'location' : undefined} onClick={closeMenu}>{title}</a>)}
        </div>)}
    </nav>
  </header>;
}
