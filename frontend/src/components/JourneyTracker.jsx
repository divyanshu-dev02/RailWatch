import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import JourneyHistory from './JourneyHistory';
import { useJourneyHistory } from '../hooks/useJourneyHistory';
import API, { getApiErrorMessage } from '../services/api';
import { canTrack, cancelled, delayText, journeyNotices, journeyTime, platformForAlert, runKey, timing } from '../utils/journey';

const STORAGE = 'railwatch.saved-journeys.v1';
const POLL_INTERVAL = 5 * 60_000;
const requestsPerBatch = 4;
const formatTime = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
const time = (value) => value && Number.isFinite(Date.parse(value)) ? formatTime.format(new Date(value)) : '—';
const trainName = (train) => train.extended_train_name || train.train_name || train.train_number;
function readSaved() {
  try {
    const rows = JSON.parse(localStorage.getItem(STORAGE));
    return Array.isArray(rows) ? rows.filter((row) =>
      row && typeof row.key === 'string' && /^[A-Z0-9]{1,6}$/.test(row.code) &&
      /^\d{5}$/.test(row.number) && /^\d{4}-\d{2}-\d{2}$/.test(row.date)).slice(0, 12) : [];
  } catch {
    return [];
  }
}

function observation(code, train, fetchedAt) {
  return {
    trainNumber: train.train_number, stationCode: code, runDate: train.start_date, observedAt: fetchedAt,
    delayMinutes: timing(train, 'departure').delay, platform: platformForAlert(train),
    status: cancelled(train) ? 'CANCELLED' : train.status,
  };
}

function TimingDetails({ train, direction }) {
  const { scheduled, expected, delay } = timing(train, direction);
  return <span className="journey-timing">
    <strong>{time(expected || scheduled)}</strong>
    {expected && <small>Scheduled {time(scheduled)} · {delayText(delay)}</small>}
    {!expected && scheduled && <small>Scheduled</small>}
    {Number.isFinite(train.rescheduled_minutes) && <small>Rescheduled by {train.rescheduled_minutes} min</small>}
  </span>;
}

export default function JourneyTracker() {
  const history = useJourneyHistory();
  const { save: saveHistory } = history;
  const [now, setNow] = useState(Date.now);
  const [code, setCode] = useState('');
  const [board, setBoard] = useState(null);
  const [saved, setSaved] = useState(readSaved);
  const [direction, setDirection] = useState('departure');
  const [boardBusy, setBoardBusy] = useState(false);
  const [refreshBusy, setRefreshBusy] = useState(false);
  const [boardError, setBoardError] = useState('');
  const [journeyMessage, setJourneyMessage] = useState('');
  const [alertsEnabled, setAlertsEnabled] = useState(false);
  const [desktopEnabled, setDesktopEnabled] = useState(false);
  const [alerts, setAlerts] = useState([]);
  const boards = useRef(new Map());
  const pending = useRef(new Map());
  const refreshing = useRef(false);

  useEffect(() => {
    try {
      const journeys = saved.map(({ key, code, date, number, name, departure, status }) =>
        ({ key, code, date, number, name, departure, status }));
      localStorage.setItem(STORAGE, JSON.stringify(journeys));
    }
    catch { /* Journeys remain available for this session. */ }
  }, [saved]);

  useEffect(() => {
    if (!board && !saved.length) return;
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, [board, saved.length]);

  const fetchBoard = useCallback((stationCode) => {
    const cached = boards.current.get(stationCode);
    if (cached && Date.now() - cached.received < 60_000) return Promise.resolve(cached.data);
    if (pending.current.has(stationCode)) return pending.current.get(stationCode);
    const request = API.get(`/api/station-board/${stationCode}`).then(({ data }) => {
      boards.current.set(stationCode, { data, received: Date.now() });
      return data;
    }).finally(() => pending.current.delete(stationCode));
    pending.current.set(stationCode, request);
    return request;
  }, []);

  async function showBoard(event) {
    event.preventDefault();
    const stationCode = code.trim().toUpperCase();
    if (!/^[A-Z0-9]{1,6}$/.test(stationCode)) return;
    setBoardBusy(true);
    setBoardError('');
    try { setBoard(await fetchBoard(stationCode)); }
    catch (error) {
      setBoard(null);
      setBoardError(getApiErrorMessage(error, 'Unable to load this station board.'));
    } finally { setBoardBusy(false); }
  }

  function saveJourney(train) {
    const key = runKey(board.stationCode, train);
    if (saved.some((journey) => journey.key === key)) return;
    if (saved.length >= 12) {
      setJourneyMessage('Remove a saved journey before adding another.');
      return;
    }
    setSaved((current) => [...current, {
      key, code: board.stationCode, date: train.start_date, number: train.train_number,
      name: trainName(train), departure: journeyTime(train), status: train.status,
      latest: { train, fetchedAt: board.fetchedAt, platform: platformForAlert(train), delay: timing(train, 'departure').delay },
    }]);
    setJourneyMessage(`Saved ${trainName(train)} from ${board.stationCode}.`);
    void saveHistory([observation(board.stationCode, train, board.fetchedAt)]);
  }

  const refreshJourneys = useCallback(async (journeys, automatic = false) => {
    if (refreshing.current) return;
    const candidates = journeys.filter((journey) => canTrack(journey, Date.now()));
    if (!candidates.length) {
      if (!automatic) setJourneyMessage('No saved departures are inside the current live tracking window.');
      return;
    }
    refreshing.current = true;
    setRefreshBusy(true);
    const stationCodes = [...new Set(candidates.map(({ code }) => code))];
    const responses = [];
    for (let offset = 0; offset < stationCodes.length; offset += requestsPerBatch) {
      responses.push(...await Promise.allSettled(stationCodes.slice(offset, offset + requestsPerBatch).map(fetchBoard)));
      if (responses.some((response) => response.status === 'rejected' && response.reason.response?.status === 429)) break;
    }
    const updates = new Map();
    const observations = [];
    for (const journey of candidates) {
      const response = responses[stationCodes.indexOf(journey.code)];
      if (response?.status !== 'fulfilled') continue;
      const snapshot = response.value;
      const train = snapshot.trains.find((row) => runKey(journey.code, row) === journey.key);
      if (!train) continue;
      observations.push(observation(journey.code, train, snapshot.fetchedAt));
      const nextPlatform = platformForAlert(train);
      const nextDelay = timing(train, 'departure').delay;
      const previous = journey.latest && Date.now() - Date.parse(journey.latest.fetchedAt) < 86_400_000
        ? journey.latest : null;
      const status = cancelled(train) ? 'CANCELLED' : train.status;
      const notices = alertsEnabled && previous?.fetchedAt !== snapshot.fetchedAt
        ? journeyNotices(previous, { platform: nextPlatform, delay: nextDelay, status }) : [];
      updates.set(journey.key, {
        departure: journeyTime(train) || journey.departure, status,
        latest: { train, platform: nextPlatform, delay: nextDelay, status, fetchedAt: snapshot.fetchedAt },
      });
      if (notices.length) {
        const message = `${journey.name} at ${journey.code}. ${notices.join(' ')}`;
        setAlerts((current) => [message, ...current].slice(0, 8));
        if (desktopEnabled && 'Notification' in window && Notification.permission === 'granted') {
          try { new Notification('RailWatch journey update', { body: message }); }
          catch { /* In-app alerts still work. */ }
        }
      }
    }
    setSaved((current) => current.map((journey) => updates.has(journey.key)
      ? { ...journey, ...updates.get(journey.key) } : journey));
    if (responses.some((response) => response.status === 'rejected')) {
      setJourneyMessage('Some live updates are unavailable. The last successful check is shown.');
    } else if (!automatic) {
      setJourneyMessage(updates.size === candidates.length
        ? 'Journey status updated.' : 'Some runs are outside the station board or no longer listed.');
    }
    void saveHistory(observations);
    refreshing.current = false;
    setRefreshBusy(false);
  }, [alertsEnabled, desktopEnabled, fetchBoard, saveHistory]);

  useEffect(() => {
    if (!alertsEnabled || !saved.some((journey) => canTrack(journey, Date.now()))) return;
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refreshJourneys(saved, true);
    }, POLL_INTERVAL);
    return () => window.clearInterval(id);
  }, [alertsEnabled, saved, refreshJourneys]);

  const rows = useMemo(() => (board?.trains ?? []).filter((train) => train[`scheduled_${direction}`] || train[`estimated_${direction}`])
    .sort((a, b) => Date.parse(a[`estimated_${direction}`] || a[`scheduled_${direction}`]) -
      Date.parse(b[`estimated_${direction}`] || b[`scheduled_${direction}`])), [board, direction]);

  async function enableDesktop() {
    if ('Notification' in window) setDesktopEnabled(await Notification.requestPermission() === 'granted');
  }

  return <>
    <section className="lookup-panel dashboard-section journey-panel" aria-labelledby="station-board-heading">
      <div className="lookup-heading"><h2 id="station-board-heading">Live station board</h2>
        <p>Arrivals and departures from two hours ago through the next four hours. Times are in IST.</p></div>
      <form className="search-form" onSubmit={showBoard}>
        <label htmlFor="board-code">Station code</label>
        <div className="form-row">
          <input id="board-code" value={code} onChange={(event) => setCode(event.target.value.toUpperCase())}
            pattern="[A-Z0-9]{1,6}" maxLength={6} required disabled={boardBusy} placeholder="NDLS, HWH, or MDU" />
          <button type="submit" className="primary-button" disabled={boardBusy || !code.trim()}>{boardBusy ? 'Loading…' : 'Show board'}</button>
        </div>
      </form>
      {boardError && <p role="alert" className="field-error">{boardError}</p>}
      {board && <div className="board-results" aria-busy={boardBusy}>
        <div className="board-toolbar"><div className="ranking-metrics" role="group" aria-label="Board direction">
          <button type="button" aria-pressed={direction === 'departure'} onClick={() => setDirection('departure')}>Departures</button>
          <button type="button" aria-pressed={direction === 'arrival'} onClick={() => setDirection('arrival')}>Arrivals</button>
        </div><small>{board.stationCode} · Checked {time(board.fetchedAt)} IST</small></div>
        {rows.length ? <div className="board-scroll" tabIndex={0} role="region" aria-label="Live train times">
          <table className="journey-table"><thead><tr><th scope="col">Train</th><th scope="col">Time (IST)</th><th scope="col">Platform</th><th scope="col">Run status</th><th scope="col">Journey</th></tr></thead>
            <tbody>{rows.map((train, index) => {
              const key = runKey(board.stationCode, train);
              const alreadySaved = saved.some((journey) => journey.key === key);
              const trackable = direction === 'departure' && !cancelled(train) &&
                /^\d{5}$/.test(train.train_number) && /^\d{4}-\d{2}-\d{2}$/.test(train.start_date) &&
                canTrack({ departure: journeyTime(train), status: train.status }, now);
              return <tr key={`${key}:${index}`}><th scope="row">{trainName(train)}<small>#{train.train_number}</small></th>
                <td><TimingDetails train={train} direction={direction} /></td>
                <td>{train.platform_number || '—'}{train.platform_number && train.platform_basis && <small>{train.platform_basis}</small>}</td>
                <td>{(train.status || 'Unknown').replaceAll('_', ' ').toLowerCase()}
                  {train.cancellation?.status === 'PARTIALLY_CANCELLED' && <small>{train.cancellation.message || 'Partial cancellation'}</small>}</td>
                <td>{trackable && <button type="button" className="export-button" disabled={alreadySaved}
                  onClick={() => saveJourney(train)}>{alreadySaved ? 'Saved' : 'Track train'}</button>}</td></tr>;
            })}</tbody>
          </table>
        </div> : <p className="trend-empty">No trains are listed for this direction in the current window.</p>}
      </div>}
      <p className="form-hint">Data from <a href="https://railcore.tech">RailCore</a></p>
    </section>

    <section className="lookup-panel dashboard-section journey-panel" aria-labelledby="my-journeys-heading">
      <div className="lookup-heading"><h2 id="my-journeys-heading">My journeys</h2>
        <p>Save a departure from the station board. Journeys are stored on this device.</p></div>
      <div className="journey-actions">
        <button type="button" className="export-button" disabled={!saved.length || refreshBusy}
          onClick={() => void refreshJourneys(saved)}>{refreshBusy ? 'Checking…' : 'Check updates'}</button>
        <label><input type="checkbox" checked={alertsEnabled} onChange={(event) => {
          setAlertsEnabled(event.target.checked);
          if (event.target.checked) void refreshJourneys(saved, true);
        }} /> Journey alerts</label>
        {alertsEnabled && 'Notification' in window && !desktopEnabled && <button type="button" className="export-button" onClick={() => void enableDesktop()}>Enable desktop notifications</button>}
      </div>
      {alertsEnabled && <p className="form-hint">Checks active departures every five minutes while this page is open and visible. Alerts cover platform changes, delays of 15 minutes or more, and cancellations.</p>}
      {journeyMessage && <p role="status" className="form-hint">{journeyMessage}</p>}
      {alerts.length > 0 && <ul className="journey-alerts" aria-live="polite">{alerts.map((message, index) => <li key={`${index}:${message}`}>{message}</li>)}</ul>}
      {!saved.length && <p className="trend-empty">You haven’t saved any journeys.</p>}
      <ul className="saved-journeys">
        {saved.map((journey) => {
          const latest = journey.latest && now - Date.parse(journey.latest.fetchedAt) < 86_400_000 ? journey.latest : null;
          const recent = latest && now - Date.parse(latest.fetchedAt) < 10 * 60_000;
          return <li key={journey.key}>
            <div><strong>{journey.name} · #{journey.number}</strong><small>Board at {journey.code} · Run started or scheduled to start {journey.date}</small>
              {recent ? <>
                <div className="saved-timings"><span>Arrival <TimingDetails train={latest.train} direction="arrival" /></span><span>Departure <TimingDetails train={latest.train} direction="departure" /></span></div>
                <small>Platform {latest.train.platform_number || 'not reported'}{latest.train.platform_basis ? ` (${latest.train.platform_basis})` : ''} · {(latest.status || latest.train.status)?.replaceAll('_', ' ').toLowerCase()} · Checked {time(latest.fetchedAt)} IST</small>
              </> : <small>{latest ? `Last checked ${time(latest.fetchedAt)} IST. Refresh for current times.` : 'Check updates for boarding times and platform.'}</small>}
            </div>
            <button type="button" className="export-button" onClick={() => setSaved((current) => current.filter(({ key }) => key !== journey.key))}>Remove</button>
          </li>;
        })}
      </ul>
      <p className="form-hint">Data from <a href="https://railcore.tech">RailCore</a>. Confirm last-minute changes on the station display.</p>
    </section>
    <JourneyHistory {...history} />
  </>;
}
