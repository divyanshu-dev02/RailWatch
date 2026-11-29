import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Navbar from '../components/Navbar';
import railwayPhoto from '../assets/rail-dusk.jpg';
import railwayPhotoSmall from '../assets/rail-dusk-small.jpg';
import SearchBar from '../components/SearchBar';
import ResultCard from '../components/ResultCard';
import TrainStatus from '../components/TrainStatus';
import { addDaysToDateString, getLocalDateString } from '../utils/date';
const JourneyTracker = lazy(() => import('../components/JourneyTracker'));
const StationComparison = lazy(() => import('../components/StationComparison'));
const CongestionChart = lazy(() => import('../components/CongestionChart'));
import {
  getApiErrorMessage,
  getCongestionByPnr,
  getCongestionByStationAndDate,
  getDashboard,
  getDemoTick,
  getStreamUrl,
  getStationHistory,
} from '../services/api';

const trainStatusEnabled = import.meta.env.VITE_RAILCORE_ENABLED === 'true';
const sampleData = import.meta.env.VITE_SAMPLE_DATA === 'true';
const demoMode = import.meta.env.VITE_DEMO_MODE === 'true';
const emptyDashboard = { totalPassengers: 0, lowStations: 0, mediumStations: 0, highStations: 0, stations: [], trend: [], lastUpdated: null };

const Dashboard = () => {
  const [darkMode, setDarkMode] = useState(() => {
    try { return localStorage.getItem('railwatch.theme') !== 'light'; }
    catch { return true; }
  });

  useEffect(() => {
    try { localStorage.setItem('railwatch.theme', darkMode ? 'dark' : 'light'); }
    catch { /* Keep the selected theme for this session. */ }
  }, [darkMode]);
  const [date, setDate] = useState(getLocalDateString);
  const [dashboard, setDashboard] = useState(emptyDashboard);
  const [resultData, setResultData] = useState(null);
  const [dashboardLoading, setDashboardLoading] = useState(true);
  const [searchLoading, setSearchLoading] = useState(false);
  const [error, setError] = useState(null);
  const [streamStatus, setStreamStatus] = useState('connecting');
  const [demoLoading, setDemoLoading] = useState(false);
  const [selectedStationId, setSelectedStationId] = useState(null);
  const [stationHistory, setStationHistory] = useState([]);
  const [stationHistoryLoading, setStationHistoryLoading] = useState(false);
  const requestRef = useRef(null);
  const stationRequestRef = useRef(null);

  useEffect(() => () => stationRequestRef.current?.abort(), []);

  const loadDashboard = useCallback(async () => {
    requestRef.current?.abort();
    const controller = new AbortController();
    requestRef.current = controller;
    setDashboardLoading(true);
    try {
      setDashboard(await getDashboard(date, { signal: controller.signal }));
      setError(null);
    } catch (err) {
      if (err.name !== 'CanceledError' && err.name !== 'AbortError') {
        setError(getApiErrorMessage(err, 'Unable to load dashboard data. Check the connection and try again.'));
      }
    } finally {
      if (!controller.signal.aborted) setDashboardLoading(false);
    }
  }, [date]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void loadDashboard(); }, 0);
    return () => {
      window.clearTimeout(timer);
      requestRef.current?.abort();
    };
  }, [loadDashboard]);

  useEffect(() => {
    let source;
    let reconnectTimer;
    let attempts = 0;
    let stopped = false;

    const connect = () => {
      if (stopped) return;
      source = new EventSource(getStreamUrl());
      source.onopen = () => {
        attempts = 0;
        setStreamStatus('connected');
      };
      source.onerror = () => {
        source.close();
        if (!stopped) {
          setStreamStatus('reconnecting');
          attempts += 1;
          reconnectTimer = window.setTimeout(connect, Math.min(1000 * 2 ** attempts, 30000));
        }
      };
      source.addEventListener('congestion-update', (event) => {
        try {
          const update = JSON.parse(event.data);
          if (update.journeyDate !== date) return;
          setDashboard((current) => {
            const previous = current.stations.find((station) => station.stationId === update.stationId);
            if (!previous) return current;
            const stations = current.stations.map((station) => station.stationId === update.stationId ? update : station);
            const totalPassengers = current.totalPassengers + update.totalPassengers - previous.totalPassengers;
            return {
              ...current,
              stations,
              totalPassengers,
              lowStations: stations.filter((station) => station.congestionLevel === 'LOW').length,
              mediumStations: stations.filter((station) => station.congestionLevel === 'MEDIUM').length,
              highStations: stations.filter((station) => station.congestionLevel === 'HIGH').length,
              lastUpdated: update.eventTimestamp,
            };
          });
        } catch {
          setError('Received an unreadable live update. The dashboard snapshot is unchanged.');
        }
      });
    };
    connect();
    return () => {
      stopped = true;
      window.clearTimeout(reconnectTimer);
      source?.close();
    };
  }, [date]);

  const handlePnrSearch = async (pnr) => {
    setSearchLoading(true);
    setError(null);
    setResultData(null);
    try {
      setResultData(await getCongestionByPnr(pnr));
    } catch (err) {
      setError(getApiErrorMessage(err, 'PNR not found. Check the number and try again.'));
    } finally {
      setSearchLoading(false);
    }
  };

  const changeDashboardDate = (selectedDate) => {
    if (!selectedDate || selectedDate === date) return;
    requestRef.current?.abort();
    stationRequestRef.current?.abort();
    setDashboard(emptyDashboard);
    setDashboardLoading(true);
    setDate(selectedDate);
    setSelectedStationId(null);
    setStationHistory([]);
    setResultData(null);
    setError(null);
  };

  const handleStationSearch = (stationId, selectedDate) => {
    changeDashboardDate(selectedDate);
    void loadStation(stationId, selectedDate, true);
  };

  const loadStation = async (stationId, selectedDate, includeResult = false) => {
    stationRequestRef.current?.abort();
    const controller = new AbortController();
    stationRequestRef.current = controller;
    const options = { signal: controller.signal };
    setSelectedStationId(stationId);
    setStationHistoryLoading(true);
    setSearchLoading(includeResult);
    setError(null);
    if (includeResult) setResultData(null);
    try {
      const from = addDaysToDateString(selectedDate, -6);
      const [history, result] = await Promise.all([
        getStationHistory(stationId, from, selectedDate, options),
        includeResult ? getCongestionByStationAndDate(stationId, selectedDate, options) : null,
      ]);
      if (controller.signal.aborted) return;
      setStationHistory(history);
      if (includeResult) setResultData(result);
    } catch (err) {
      if (controller.signal.aborted) return;
      setStationHistory([]);
      setError(getApiErrorMessage(err, 'Unable to load the selected station data.'));
    } finally {
      if (!controller.signal.aborted) {
        setSearchLoading(false);
        setStationHistoryLoading(false);
      }
    }
  };

  const exportCsv = () => {
    const rows = [
      ['Station', 'City', 'Passengers', 'Congestion', 'Journey date'],
      ...dashboard.stations.map((station) => [station.stationName, station.city, station.totalPassengers, station.congestionLevel, station.journeyDate]),
    ];
    const csv = rows.map((row) => row.map((value) => `"${String(value ?? '').replaceAll('"', '""')}"`).join(',')).join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `railwatch-${date}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const handleDemoTick = async () => {
    setDemoLoading(true);
    try {
      await getDemoTick();
    } catch (err) {
      setError(getApiErrorMessage(err, 'Demo update unavailable right now.'));
    } finally {
      setDemoLoading(false);
    }
  };

  const chartData = useMemo(() => (dashboard.stations || []).map((station) => ({
    stationId: station.stationId,
    name: station.stationName,
    city: station.city,
    passengers: station.totalPassengers,
    capacity: station.stationCapacity,
    utilization: station.utilizationPercent,
    congestionLevel: station.congestionLevel,
  })).sort((a, b) => b.passengers - a.passengers), [dashboard.stations]);

  const hasData = dashboard.stations.length > 0;
  const hasAnalytics = hasData || dashboard.trend.length > 0;

  return (
    <div className={`${darkMode ? 'theme-dark' : 'theme-light'} min-h-screen overflow-x-hidden`}>
      <a className="skip-link" href="#main-content">Skip to main content</a>
      <Navbar darkMode={darkMode} setDarkMode={setDarkMode} trainStatusEnabled={trainStatusEnabled} />
      <main id="main-content" className="dashboard-main" tabIndex={-1}>
        <header className="workspace-header">
          <picture className="workspace-art" aria-hidden="true">
            <source media="(max-width: 700px)" srcSet={railwayPhotoSmall} />
            <img src={railwayPhoto} alt="" width="1320" height="660" fetchPriority="high" />
          </picture>
          <div className="workspace-intro">
            <div className="workspace-meta">
              {sampleData && <span className="sample-label">Sample crowding data</span>}
              <span className="status-pill" role="status">
                <span className={`status-dot ${streamStatus === 'connected' ? 'status-dot-live' : ''}`} aria-hidden="true" />
                {streamStatus === 'connected' ? 'Dashboard connected' : streamStatus === 'connecting' ? 'Connecting dashboard' : 'Reconnecting dashboard'}
              </span>
            </div>
            <h1>Plan your rail journey</h1>
            <p className="workspace-description">Check live train times, find your platform, and track your departure.</p>
            <div className="workspace-actions">
              {trainStatusEnabled && <a className="primary-button" href="#station-board-heading">Open live station board</a>}
              <a className="secondary-button" href="#search-heading">Find a station</a>
            </div>
          </div>
        </header>

        <section aria-labelledby="overview-heading" className="dashboard-section">
          <div className="section-heading">
            <h2 id="overview-heading">Network overview</h2>
            <label className="date-chip dashboard-date">
              Data date
              <input
                type="date"
                value={date}
                onChange={(event) => changeDashboardDate(event.target.value)}
                disabled={searchLoading || stationHistoryLoading}
              />
            </label>
          </div>
          <div className="kpi-grid">
            <Kpi label="Booked passengers" value={dashboard.totalPassengers} tone="indigo" hint="Across monitored stations" />
            <Kpi label="Low congestion" value={dashboard.lowStations} tone="green" hint="Stations in the low band" />
            <Kpi label="Medium congestion" value={dashboard.mediumStations} tone="amber" hint="Stations in the medium band" />
            <Kpi label="High congestion" value={dashboard.highStations} tone="red" hint="Stations in the high band" />
          </div>
          <CongestionSummary dashboard={dashboard} loading={dashboardLoading} />
        </section>

        <div className={`lookup-grid ${trainStatusEnabled ? 'lookup-grid-split' : ''}`}>
          <section className="lookup-panel" aria-labelledby="search-heading">
            <div className="lookup-heading">
              <h2 id="search-heading">Station lookup</h2>
              <p>Check crowding at a station on a selected date.</p>
            </div>
            <SearchBar onSearchPnr={handlePnrSearch} onSearchStation={handleStationSearch} loading={searchLoading} />
            {resultData && <div className="lookup-result"><ResultCard data={resultData} /></div>}
          </section>
          {trainStatusEnabled && <TrainStatus />}
        </div>
        {error && <div className="alert alert-error dashboard-feedback" role="alert"><strong>Something went wrong.</strong><span>{error}</span><button type="button" onClick={() => setError(null)} aria-label="Dismiss error">Dismiss</button></div>}

        <Suspense fallback={<p className="trend-empty" role="status">Loading travel tools…</p>}>
          {trainStatusEnabled && <JourneyTracker />}
          <StationComparison />
        </Suspense>

        <section id="analytics" aria-labelledby="analytics-heading" className="scroll-mt-24">
          <div className="section-heading"><h2 id="analytics-heading">Congestion analytics</h2></div>
          <div className="analytics-toolbar">
            <div><span className={`freshness-dot ${dashboard.lastUpdated ? 'fresh' : ''}`} /> {dashboard.lastUpdated ? `Data refreshed ${new Date(dashboard.lastUpdated).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : 'Waiting for data'}</div>
            <div className="analytics-actions">
              <button type="button" className="export-button" onClick={() => void loadDashboard()} disabled={dashboardLoading} aria-label="Refresh dashboard data">
                {dashboardLoading ? 'Refreshing…' : 'Refresh'}
              </button>
              <button type="button" className="export-button" onClick={exportCsv} disabled={!hasData}>Export CSV</button>
            </div>
          </div>
          {dashboardLoading && !hasAnalytics ? <DashboardSkeleton /> : hasAnalytics ? <Suspense fallback={<DashboardSkeleton />}><CongestionChart date={date} chartData={chartData} trendData={dashboard.trend} stationHistory={stationHistory} stationHistoryLoading={stationHistoryLoading} selectedStationId={selectedStationId} onSelectStation={(stationId) => void loadStation(stationId, date)} /></Suspense> : <EmptyState onRetry={loadDashboard} />}
        </section>
        {demoMode && <button className="demo-button" type="button" onClick={handleDemoTick} disabled={demoLoading}>{demoLoading ? 'Simulating…' : 'Simulate update'}</button>}
      </main>
      <footer className="dashboard-footer"><span>RailWatch</span><a href="#main-content">Back to top ↑</a></footer>
    </div>
  );
};

function CongestionSummary({ dashboard, loading }) {
  const bands = [
    { title: 'Low', value: dashboard.lowStations, tone: 'low' },
    { title: 'Medium', value: dashboard.mediumStations, tone: 'medium' },
    { title: 'High', value: dashboard.highStations, tone: 'high' },
  ];
  const total = bands.reduce((sum, band) => sum + band.value, 0);
  return <aside className="congestion-summary" aria-label="Station congestion split">
    <div className="congestion-summary-heading">
      <span>Stations by congestion</span>
      <strong>{loading && !total ? 'Loading…' : `${total} stations`}</strong>
    </div>
    <div className="congestion-summary-bar" aria-hidden="true">
      {bands.filter(({ value }) => value > 0).map(({ tone, value }) =>
        <span className={`band-${tone}`} key={tone} style={{ flexGrow: value }} />)}
    </div>
    <ul>{bands.map(({ title, tone, value }) => <li key={tone}>
      <span className={`band-dot band-${tone}`} aria-hidden="true" />
      {title} <strong>{loading && !total ? '–' : value}</strong>
    </li>)}</ul>
  </aside>;
}

const Kpi = ({ label, value, tone, hint }) => <article className={`kpi-card kpi-${tone}`}><div className="kpi-label"><span className="kpi-indicator" aria-hidden="true" />{label}</div><strong>{Number(value || 0).toLocaleString()}</strong><small>{hint}</small><span className="kpi-line" aria-hidden="true" /></article>;
const DashboardSkeleton = () => <div className="chart-grid" aria-label="Loading analytics" role="status"><div className="chart-skeleton skeleton" /><div className="chart-skeleton skeleton" /></div>;
const EmptyState = ({ onRetry }) => <div className="empty-state"><div className="empty-icon" aria-hidden="true">◌</div><h3>No station data yet</h3><p>No reservation records are available for this date. Try again or choose another date.</p><button className="secondary-button" type="button" onClick={onRetry}>Retry loading</button></div>;

export default Dashboard;
