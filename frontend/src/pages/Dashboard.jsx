import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Navbar from '../components/Navbar';
import SearchBar from '../components/SearchBar';
import ResultCard from '../components/ResultCard';
import TrainStatus from '../components/TrainStatus';
import { addDaysToDateString, getLocalDateString } from '../utils/date';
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

const demoMode = import.meta.env.VITE_DEMO_MODE === 'true';
const emptyDashboard = { totalPassengers: 0, lowStations: 0, mediumStations: 0, highStations: 0, stations: [], trend: [], lastUpdated: null };

const Dashboard = () => {
  const [darkMode, setDarkMode] = useState(true);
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
    setDashboard(emptyDashboard);
    setDashboardLoading(true);
    setDate(selectedDate);
    setSelectedStationId(null);
    setStationHistory([]);
    setResultData(null);
    setError(null);
  };

  const handleStationSearch = async (stationId, selectedDate) => {
    changeDashboardDate(selectedDate);
    setSelectedStationId(stationId);
    setSearchLoading(true);
    setStationHistoryLoading(true);
    setError(null);
    try {
      const from = addDaysToDateString(selectedDate, -6);
      const [stationResult, history] = await Promise.all([
        getCongestionByStationAndDate(stationId, selectedDate),
        getStationHistory(stationId, from, selectedDate),
      ]);
      setResultData(stationResult);
      setStationHistory(history);
    } catch (err) {
      setResultData(null);
      setStationHistory([]);
      setError(getApiErrorMessage(err, 'Unable to load the selected station data.'));
    } finally {
      setSearchLoading(false);
      setStationHistoryLoading(false);
    }
    document.getElementById('analytics')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleSelectStation = async (stationId) => {
    setSelectedStationId(stationId);
    setStationHistoryLoading(true);
    try {
      const from = addDaysToDateString(date, -6);
      setStationHistory(await getStationHistory(stationId, from, date));
    } catch (err) {
      setStationHistory([]);
      setError(getApiErrorMessage(err, 'Unable to load station history.'));
    } finally {
      setStationHistoryLoading(false);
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
    name: station.stationName.replace(' Railway Station', '').replace(' Junction', ' Jn'),
    city: station.city,
    passengers: station.totalPassengers,
    capacity: station.stationCapacity,
    utilization: station.utilizationPercent,
    congestionLevel: station.congestionLevel,
  })).sort((a, b) => b.passengers - a.passengers), [dashboard.stations]);

  const hasData = dashboard.stations.length > 0;

  return (
    <div className={`${darkMode ? 'theme-dark' : 'theme-light'} min-h-screen overflow-x-hidden`}>
      <a className="skip-link" href="#main-content">Skip to main content</a>
      <Navbar darkMode={darkMode} setDarkMode={setDarkMode} />
      <main id="main-content" className="relative z-10 mx-auto max-w-7xl px-4 pb-16 pt-28 sm:px-6 lg:px-8">
        <header className="hero-shell">
          <div className="hero-topline">
            <div className="status-pill" role="status" aria-live="polite">
              <span className={`status-dot ${streamStatus === 'connected' ? 'status-dot-live' : ''}`} aria-hidden="true" />
              {streamStatus === 'connected' ? 'Live stream connected' : streamStatus === 'connecting' ? 'Connecting to live stream' : 'Live stream reconnecting'}
            </div>
            <span className="hero-date">{import.meta.env.VITE_SAMPLE_DATA === 'true' ? 'Sample data' : 'Operational view'} · {date}</span>
          </div>
          <div className="hero-copy-block">
            <p className="eyebrow">Railway intelligence platform</p>
            <h1>See the station ahead.<br /><span>Move with confidence.</span></h1>
            <p className="hero-copy">A clear, live view of passenger pressure across your network, built for faster operational decisions.</p>
          </div>
        </header>

        <section aria-labelledby="overview-heading" className="mb-10">
          <div className="section-heading">
            <div><p className="eyebrow">Network overview</p><h2 id="overview-heading">{date === getLocalDateString() ? 'Today at a glance' : 'Network at a glance'}</h2></div>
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
            <Kpi label="Passengers tracked" value={dashboard.totalPassengers} tone="indigo" hint="Across monitored stations" />
            <Kpi label="Low congestion" value={dashboard.lowStations} tone="green" hint="Within normal range" />
            <Kpi label="Medium congestion" value={dashboard.mediumStations} tone="amber" hint="Needs attention" />
            <Kpi label="High congestion" value={dashboard.highStations} tone="red" hint="Immediate attention" />
          </div>
        </section>

        <section aria-labelledby="search-heading" className="mb-10">
          <div className="section-heading compact"><div><p className="eyebrow">Explore the network</p><h2 id="search-heading">Search RailWatch</h2></div></div>
          <SearchBar onSearchPnr={handlePnrSearch} onSearchStation={handleStationSearch} loading={searchLoading} />
          {error && <div className="alert alert-error" role="alert"><strong>Something went wrong.</strong><span>{error}</span><button type="button" onClick={() => setError(null)} aria-label="Dismiss error">Dismiss</button></div>}
          {resultData && <ResultCard data={resultData} />}
        </section>

        {import.meta.env.VITE_RAILCORE_ENABLED === 'true' && <TrainStatus />}

        <section id="analytics" aria-labelledby="analytics-heading" className="scroll-mt-24">
          <div className="section-heading"><div><p className="eyebrow">Live analytics</p><h2 id="analytics-heading">Congestion pulse</h2></div>{dashboard.lastUpdated && <span className="muted">Updated {new Date(dashboard.lastUpdated).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</span>}</div>
          <div className="analytics-toolbar">
            <div><span className={`freshness-dot ${dashboard.lastUpdated ? 'fresh' : ''}`} /> {dashboard.lastUpdated ? `Data refreshed ${new Date(dashboard.lastUpdated).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : 'Waiting for data'}</div>
            <div className="analytics-actions">
              <span className={`stream-status stream-${streamStatus}`} role="status" aria-live="polite">
                <span className="status-dot" aria-hidden="true" />
                {streamStatus === 'connected' ? 'Live updates on' : streamStatus === 'connecting' ? 'Connecting…' : 'Retrying connection'}
              </span>
              <button type="button" className="export-button" onClick={() => void loadDashboard()} disabled={dashboardLoading} aria-label="Refresh dashboard data">
                {dashboardLoading ? 'Refreshing…' : 'Refresh'}
              </button>
              <button type="button" className="export-button" onClick={exportCsv} disabled={!hasData}>Export all CSV ↗</button>
            </div>
          </div>
          {dashboardLoading && !hasData ? <DashboardSkeleton /> : hasData ? <Suspense fallback={<DashboardSkeleton />}><CongestionChart darkMode={darkMode} chartData={chartData} trendData={dashboard.trend} stationHistory={stationHistoryLoading ? [] : stationHistory} selectedStationId={selectedStationId} onSelectStation={handleSelectStation} /></Suspense> : <EmptyState onRetry={loadDashboard} />}
        </section>
        {demoMode && <button className="demo-button" type="button" onClick={handleDemoTick} disabled={demoLoading}>{demoLoading ? 'Simulating…' : 'Simulate update'}</button>}
      </main>
      <footer className="site-footer"><span>RailWatch</span><span>Passenger intelligence, made visible.</span></footer>
    </div>
  );
};

const Kpi = ({ label, value, tone, hint }) => <article className={`kpi-card kpi-${tone}`}><div className="kpi-label"><span className="kpi-indicator" aria-hidden="true" />{label}</div><strong>{Number(value || 0).toLocaleString()}</strong><small>{hint}</small><span className="kpi-line" aria-hidden="true" /></article>;
const DashboardSkeleton = () => <div className="chart-grid" aria-label="Loading analytics" role="status"><div className="chart-skeleton skeleton" /><div className="chart-skeleton skeleton" /></div>;
const EmptyState = ({ onRetry }) => <div className="empty-state"><div className="empty-icon" aria-hidden="true">◌</div><h3>No station data yet</h3><p>No station data is available for this date. Try again or choose another date.</p><button className="secondary-button" type="button" onClick={onRetry}>Retry loading</button></div>;

export default Dashboard;
