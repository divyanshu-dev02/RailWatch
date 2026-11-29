import { memo, useMemo, useState } from 'react';
import { addDaysToDateString } from '../utils/date';

const formatNumber = new Intl.NumberFormat().format;
const formatCompact = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 }).format;
const formatDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });
const shortDate = (date) => formatDate.format(new Date(date));
const RANKING_LIMIT = 8;
const PLOT_HEIGHT = 156;

const PassengerTrend = memo(function PassengerTrend({ points, endDate, title, loading = false, prompt }) {
  const days = useMemo(() => {
    const counts = new Map(points.map(({ date, totalPassengers }) => [date, totalPassengers]));
    return Array.from({ length: 7 }, (_, index) => {
      const date = addDaysToDateString(endDate, index - 6);
      return { date, count: counts.get(date) };
    });
  }, [points, endDate]);

  if (loading || prompt || !days.some(({ count }) => count != null)) {
    return <p className="trend-empty" role={loading ? 'status' : undefined}>
      {loading ? 'Loading station history…' : (prompt || 'No passenger observations for these dates.')}
    </p>;
  }

  const max = Math.max(2, ...days.map(({ count }) => count ?? 0));
  const magnitude = 10 ** Math.floor(Math.log10(max));
  const axisMax = Math.ceil(max / magnitude) * magnitude;
  const coordinates = days.map(({ count }, index) => count == null ? null : {
    x: (index * 100 + 50) / 7,
    y: PLOT_HEIGHT - 8 - (count / axisMax) * (PLOT_HEIGHT - 16),
  });
  const path = coordinates.map((point, index) => point
    ? `${coordinates[index - 1] ? 'L' : 'M'} ${point.x} ${point.y}` : '').join(' ');

  return (
    <div className="passenger-trend">
      <div className="trend-graph" aria-hidden="true">
        <div className="trend-axis">
          {[axisMax, axisMax / 2, 0].map((tick) => <span key={tick}>{formatCompact(tick)}</span>)}
        </div>
        <div className="trend-content">
          <div className="trend-plot">
            <svg viewBox={`0 0 100 ${PLOT_HEIGHT}`} preserveAspectRatio="none">
              {[8, PLOT_HEIGHT / 2, PLOT_HEIGHT - 8].map((y) =>
                <line key={y} x1="0" x2="100" y1={y} y2={y} className="trend-gridline" />)}
              <path d={path} className="trend-line" />
            </svg>
            {coordinates.map((point, index) => point && <span key={days[index].date} className="trend-point"
              style={{ left: `${point.x}%`, top: `${point.y / PLOT_HEIGHT * 100}%` }}
              title={`${shortDate(days[index].date)} · ${formatNumber(days[index].count)} passengers`} />)}
          </div>
          <div className="trend-dates">
            {days.map(({ date }, index) => <span key={date} className={index % 2 ? 'trend-date-intermediate' : undefined}>{shortDate(date)}</span>)}
          </div>
        </div>
      </div>
      <details className="trend-values">
        <summary>View daily values</summary>
        <table aria-label={`${title} daily passenger counts`}>
          <thead><tr><th scope="col">Date</th><th scope="col">Passengers</th></tr></thead>
          <tbody>{days.map(({ date, count }) => <tr key={date}>
            <th scope="row">{shortDate(date)}</th><td>{count == null ? 'No observation' : formatNumber(count)}</td>
          </tr>)}</tbody>
        </table>
      </details>
    </div>
  );
});

function ChartCard({ title, description, className = '', children }) {
  return <article className={`chart-card analytics-card ${className}`}>
    <div className="chart-card-heading"><div><h3>{title}</h3><p>{description}</p></div></div>
    {children}
  </article>;
}

export default function CongestionChart({
  chartData, trendData, stationHistory, stationHistoryLoading, selectedStationId, onSelectStation, date,
}) {
  const [query, setQuery] = useState('');
  const [level, setLevel] = useState('ALL');
  const [metric, setMetric] = useState('passengers');
  const [showAll, setShowAll] = useState(false);
  const byUtilization = metric === 'utilization';
  const ranked = useMemo(() => {
    const search = query.trim().toLocaleLowerCase();
    return chartData.filter((station) =>
      (level === 'ALL' || station.congestionLevel === level) &&
      (!byUtilization || station.capacity > 0) &&
      (!search || `${station.name} ${station.city ?? ''}`.toLocaleLowerCase().includes(search)))
      .sort((a, b) => b[metric] - a[metric] || a.name.localeCompare(b.name));
  }, [chartData, level, metric, byUtilization, query]);
  const selected = chartData.find((station) => station.stationId === selectedStationId);
  const visible = showAll ? ranked : ranked.slice(0, RANKING_LIMIT);
  const scale = Math.max(byUtilization ? 100 : 1, ranked[0]?.[metric] ?? 0);

  return (
    <div className="analytics-grid">
      <ChartCard title="Station ranking" description="Select a station to view its passenger history." className="ranking-card">
        <div className="ranking-controls">
          <label>Find a station<input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Station or city" /></label>
          <label>Congestion<select value={level} onChange={(event) => setLevel(event.target.value)}>
            <option value="ALL">All levels</option><option value="HIGH">High</option><option value="MEDIUM">Medium</option><option value="LOW">Low</option>
          </select></label>
        </div>
        <div className="ranking-metrics" role="group" aria-label="Ranking metric">
          <button type="button" aria-pressed={!byUtilization} onClick={() => setMetric('passengers')}>Booked passengers</button>
          <button type="button" aria-pressed={byUtilization} onClick={() => setMetric('utilization')}>Capacity used</button>
        </div>
        {visible.length ? <ol className="ranking-list">
          {visible.map((station) => <li key={station.stationId}><button type="button"
            className="ranking-row" aria-pressed={station.stationId === selectedStationId}
            onClick={() => onSelectStation(station.stationId)}>
            <span className="ranking-label">
              <span className="ranking-name">{station.name}</span>
              <span className="ranking-value">{formatNumber(station[metric])}{byUtilization ? '%' : ''}</span>
            </span>
            <span className="ranking-track" aria-hidden="true">
              <span className="ranking-fill" style={{ width: `${station[metric] / scale * 100}%` }} />
            </span>
          </button></li>)}
        </ol> : <p className="trend-empty">{chartData.length ? 'No stations match these filters.' : 'No stations have reservation records for this date.'}</p>}
        <div className="ranking-footer">
          <span aria-live="polite">{visible.length} of {ranked.length} matching stations</span>
          {ranked.length > RANKING_LIMIT && <button type="button" onClick={() => setShowAll(!showAll)}>
            {showAll ? 'Show fewer' : `Show all ${ranked.length}`}
          </button>}
        </div>
      </ChartCard>
      <ChartCard title="Network trend" description="Daily booked passenger counts across monitored stations.">
        <PassengerTrend points={trendData} endDate={date} title="Network" />
      </ChartCard>
      <ChartCard title={selected ? `${selected.name} history` : 'Station history'} description="Booked passengers over seven days ending on the dashboard date.">
        <PassengerTrend points={stationHistory} endDate={date} title={selected?.name || 'Station'}
          loading={stationHistoryLoading} prompt={selected ? undefined : 'Select a station in the ranking to see its history.'} />
      </ChartCard>
    </div>
  );
}
