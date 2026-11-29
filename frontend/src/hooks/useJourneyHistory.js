import { useCallback, useState } from 'react';
import API from '../services/api';

const DEVICE_KEY = 'railwatch.history-device.v1';

function historyHeaders() {
  let device = localStorage.getItem(DEVICE_KEY);
  if (!device) {
    device = crypto.randomUUID();
    localStorage.setItem(DEVICE_KEY, device);
  }
  return { headers: { 'X-RailWatch-Device': device } };
}

export function useJourneyHistory() {
  const [history, setHistory] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const load = useCallback(async () => {
    setBusy(true);
    try {
      const { data } = await API.get('/api/journey-history', historyHeaders());
      setHistory(data);
      setMessage('');
    } catch {
      setMessage('Could not load saved journey history.');
    } finally {
      setBusy(false);
    }
  }, []);

  const save = useCallback(async (observations) => {
    if (!observations.length) return;
    try {
      await API.post('/api/journey-history', { observations }, historyHeaders());
      await load();
    } catch {
      setMessage('This check could not be added to journey history. Check updates to retry.');
    }
  }, [load]);

  return { history, busy, message, load, save };
}
