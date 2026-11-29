import { delayText } from '../utils/journey';

const timestamp = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short',
});

export default function JourneyHistory({ history, busy, message, load }) {
  return <section className="lookup-panel dashboard-section journey-panel" aria-labelledby="journey-history-heading">
    <div className="lookup-heading">
      <h2 id="journey-history-heading">Journey history</h2>
      <p>Review checks saved from this browser. Delay figures are RailCore’s reported departure estimates at your boarding station.</p>
    </div>
    <button type="button" className="export-button" disabled={busy} onClick={() => void load()}>
      {busy ? 'Loading…' : 'Refresh history'}
    </button>
    {message && <p role="status" className="form-hint">{message}</p>}
    {history && (history.entries.length ? <>
      <p className="form-hint">
        {history.entries.length} saved checks · {history.trackedJourneys} journeys · Average reported delay {delayText(history.averageDelayMinutes)}
        {history.reportedDelays > 0 && ` across ${history.reportedDelays} checks`}
      </p>
      <div className="board-scroll board-results" role="region" aria-label="Saved journey observations" tabIndex={0}>
        <table className="journey-table">
          <thead><tr><th scope="col">Checked (IST)</th><th scope="col">Train · boarding station</th><th scope="col">Run date</th><th scope="col">Departure delay</th><th scope="col">Platform</th><th scope="col">Status</th></tr></thead>
          <tbody>{history.entries.map((entry) => <tr key={`${entry.observedAt}:${entry.trainNumber}:${entry.stationCode}:${entry.runDate}`}>
            <td>{timestamp.format(new Date(entry.observedAt))}</td><th scope="row">{entry.trainNumber} · {entry.stationCode}</th>
            <td>{entry.runDate}</td><td>{delayText(entry.delayMinutes)}</td><td>{entry.platform || '—'}</td>
            <td>{entry.status?.replaceAll('_', ' ').toLowerCase() || '—'}</td>
          </tr>)}</tbody>
        </table>
      </div>
    </> : <p className="form-hint">No checks saved yet. Track a departure and check its status to start your history.</p>)}
  </section>;
}
