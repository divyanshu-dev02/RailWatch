import { useState } from 'react';

const Navbar = ({ darkMode, setDarkMode, trainStatusEnabled }) => {
  const [mobileOpen, setMobileOpen] = useState(false);
  const closeMenu = () => setMobileOpen(false);

  return (
    <nav className="site-nav" aria-label="Primary navigation">
      <div className="nav-inner">
        <a className="brand" href="#main-content" onClick={closeMenu}><span className="brand-mark" aria-hidden="true">RW</span><span><strong>RailWatch</strong></span></a>
        <div className="desktop-links"><a href="#overview-heading">Overview</a><a href="#search-heading">Stations</a>{trainStatusEnabled && <a href="#train-status-heading">Trains</a>}{trainStatusEnabled && <a href="#station-board-heading">Live board</a>}<a href="#analytics-heading">Analytics</a></div>
        <div className="nav-actions">
          <button className="icon-button" type="button" onClick={() => setDarkMode(!darkMode)} aria-label={darkMode ? 'Switch to light theme' : 'Switch to dark theme'} title="Toggle theme">{darkMode ? '☼' : '◐'}</button>
          <button className="menu-button" type="button" onClick={() => setMobileOpen(!mobileOpen)} aria-expanded={mobileOpen} aria-controls="mobile-navigation" aria-label={mobileOpen ? 'Close menu' : 'Open menu'}>☰</button>
        </div>
      </div>
      {mobileOpen && <div id="mobile-navigation" className="mobile-links"><a href="#overview-heading" onClick={closeMenu}>Overview</a><a href="#search-heading" onClick={closeMenu}>Stations</a>{trainStatusEnabled && <a href="#train-status-heading" onClick={closeMenu}>Trains</a>}{trainStatusEnabled && <a href="#station-board-heading" onClick={closeMenu}>Live board</a>}<a href="#analytics-heading" onClick={closeMenu}>Analytics</a></div>}
    </nav>
  );
};

export default Navbar;
