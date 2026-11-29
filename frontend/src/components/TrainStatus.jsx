import { useState } from 'react';
import API, { getApiErrorMessage } from '../services/api';

export default function TrainStatus() {
  const [number, setNumber] = useState('');
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function search(event) {
    event.preventDefault();
    setLoading(true);
    setError('');
    setResult(null);
    try {
      const { data } = await API.get(`/api/train-status/${number}`);
      setResult(data);
    } catch (error) {
      setError(getApiErrorMessage(error, 'Live train status is temporarily unavailable.'));
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="lookup-panel" aria-labelledby="train-status-heading">
      <div className="lookup-heading"><h2 id="train-status-heading">Live train status</h2><p>Check delays and the last reported station.</p></div>
      <form className="search-card search-form" onSubmit={search}>
        <label htmlFor="live-train-number">Train number</label>
        <div className="form-row">
          <input id="live-train-number" type="text" inputMode="numeric" pattern="[0-9]{5}"
            maxLength={5} placeholder="e.g. 12723" value={number} required disabled={loading}
            onChange={(event) => setNumber(event.target.value)} />
          <button type="submit" className="primary-button" disabled={loading || !/^[0-9]{5}$/.test(number)}>
            {loading ? 'Checking…' : 'Check status'}
          </button>
        </div>
        {error && <p role="alert" className="field-error">{error}</p>}
        {result && <div className="train-result" role="status">
          <strong>{result.train.train_name || result.train.train_number}</strong>
          <p>{result.train.status_text || 'Status unavailable'}</p>
          {result.train.current_station_name && <p>Last reported at {result.train.current_station_name}</p>}
          {result.train.journey_date && <p>Journey date {result.train.journey_date}</p>}
          <small>Fetched {new Date(result.fetchedAt).toLocaleString()}</small>
        </div>}
        <p className="form-hint">Data from <a href="https://railcore.tech">RailCore</a></p>
      </form>
    </section>
  );
}
