import { useState } from 'react';

const source = 'https://sr.indianrailways.gov.in/cris/uploads/files/1707457097521-Originating%202022-23.pdf';
const stations = [
  { code: 'MDU', name: 'Madurai Junction', annual: 6701350, daily: 18360, footfall: 38131 },
  { code: 'TEN', name: 'Tirunelveli Junction', annual: 4020879, daily: 11016, footfall: 23416 },
  { code: 'DG', name: 'Dindigul Junction', annual: 2011715, daily: 5512, footfall: 11291 },
  { code: 'RMM', name: 'Rameswaram', annual: 1088427, daily: 2982, footfall: 6516 },
  { code: 'TN', name: 'Tuticorin', annual: 712374, daily: 1952, footfall: 3623 },
  { code: 'VPT', name: 'Virudhunagar Junction', annual: 1338063, daily: 3666, footfall: 6802 },
  { code: 'CVP', name: 'Kovilpatti', annual: 873548, daily: 2393, footfall: 4756 },
];
const format = new Intl.NumberFormat('en-IN').format;

export default function StationComparison() {
  const [leftCode, setLeft] = useState('MDU');
  const [rightCode, setRight] = useState('TEN');
  const left = stations.find(({ code }) => code === leftCode);
  const right = stations.find(({ code }) => code === rightCode);

  return <section className="lookup-panel dashboard-section journey-panel" aria-labelledby="comparison-heading">
    <div className="lookup-heading">
      <h2 id="comparison-heading">Station footfall comparison</h2>
      <p>Published historical figures for selected Madurai Division stations, FY 2022–23.</p>
    </div>
    <div className="ranking-controls comparison-controls">
      <label>First station<select value={leftCode} onChange={(event) => setLeft(event.target.value)}>
        {stations.map(({ code, name }) => <option key={code} value={code} disabled={code === rightCode}>{name}</option>)}
      </select></label>
      <label>Second station<select value={rightCode} onChange={(event) => setRight(event.target.value)}>
        {stations.map(({ code, name }) => <option key={code} value={code} disabled={code === leftCode}>{name}</option>)}
      </select></label>
    </div>
    <table className="journey-table comparison-table">
      <thead><tr><th scope="col">Published metric</th><th scope="col">{left.code}</th><th scope="col">{right.code}</th></tr></thead>
      <tbody>
        <tr><th scope="row">Average daily footfall</th><td>{format(left.footfall)}</td><td>{format(right.footfall)}</td></tr>
        <tr><th scope="row">Daily originating passengers</th><td>{format(left.daily)}</td><td>{format(right.daily)}</td></tr>
        <tr><th scope="row">Annual originating passengers</th><td>{format(left.annual)}</td><td>{format(right.annual)}</td></tr>
      </tbody>
    </table>
    <p className="form-hint"><a href={source}>Source: Southern Railway, Madurai Division annual passenger report</a></p>
  </section>;
}
