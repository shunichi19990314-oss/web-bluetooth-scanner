/* Web Bluetooth Scanner — dependency-free, everything runs locally.
 * Scan -> pick a device in the browser picker -> inspect GATT services
 * and characteristics -> export the session as JSON / CSV.
 */
'use strict';

const $ = (id) => document.getElementById(id);
const devices = new Map(); // id -> record
const logEntries = [];
let selectedId = null;
let selectedDevice = null; // live BluetoothDevice while connected

const KNOWN_SERVICES = {
  '0x1800': 'Generic Access', '0x1801': 'Generic Attribute', '0x180d': 'Heart Rate',
  '0x180f': 'Battery Service', '0x181a': 'Environmental Sensing', '0x1812': 'Human Interface Device',
  '0x180a': 'Device Information', '0x181c': 'User Data', '0x1826': 'Fitness Machine',
  '0x1802': 'Immediate Alert', '0x1803': 'Link Loss', '0x1804': 'Tx Power',
  '0x1805': 'Current Time', '0x1806': 'Reference Time Update', '0x1807': 'Next DST Change',
  '0x1808': 'Glucose', '0x1809': 'Health Thermometer', '0x180e': 'Phone Alert Status',
  '0x1810': 'Blood Pressure', '0x1811': 'Alert Notification', '0x1813': 'Scan Parameters',
  '0x1814': 'Running Speed and Cadence', '0x1815': 'Automation IO', '0x1816': 'Cycling Speed and Cadence',
  '0x1818': 'Cycling Power', '0x1819': 'Location and Navigation', '0x181b': 'Body Composition',
  '0x181d': 'Weight Scale', '0x181e': 'Bond Management', '0x181f': 'Continuous Glucose Monitoring',
  '0x1820': 'Internet Protocol Support', '0x1821': 'Indoor Positioning', '0x1822': 'Pulse Oximeter',
  '0x1823': 'HTTP Proxy', '0x1824': 'Transport Discovery', '0x1825': 'Object Transfer',
};

function ts() { return new Date().toISOString(); }
function timeOfDay() { return new Date().toLocaleTimeString(); }

function log(msg) {
  const entry = { time: ts(), message: msg };
  logEntries.push(entry);
  const el = $('log');
  el.textContent += `[${timeOfDay()}] ${msg}\n`;
  el.scrollTop = el.scrollHeight;
  $('copyLogBtn').disabled = false;
}

function setStatus(text) { $('status').textContent = text; }

function normalizeUuid(value) {
  const v = String(value).trim().toLowerCase();
  if (/^0x[0-9a-f]{4}$/.test(v)) return v;
  if (/^[0-9a-f]{4}$/.test(v)) return '0x' + v;
  return v; // assume full 128-bit UUID
}

function uuidLabel(uuid) {
  const short = uuid.length === 36 && uuid.startsWith('0000') && uuid.endsWith('-0000-1000-8000-00805f9b34fb')
    ? '0x' + uuid.slice(4, 8) : uuid;
  const name = KNOWN_SERVICES[short.toLowerCase()];
  return name ? `${short} (${name})` : uuid;
}

function parseFilters() {
  const name = $('nameFilter').value.trim();
  const serviceRaw = $('serviceFilter').value.trim();
  const acceptAll = $('allDevices').checked;
  const filters = [];
  if (name) filters.push({ namePrefix: name });
  if (serviceRaw) filters.push({ services: [normalizeUuid(serviceRaw)] });
  if (filters.length === 0 && !acceptAll) {
    // No filter and "accept all" off: fall back to acceptAll so the picker still opens.
    return { acceptAllDevices: true, optionalServices: [] };
  }
  if (filters.length === 0) return { acceptAllDevices: true, optionalServices: [] };
  return { filters, optionalServices: [] };
}

function addDevice(record) {
  const existing = devices.get(record.id);
  if (existing) {
    existing.rssi = record.rssi ?? existing.rssi;
    existing.lastSeen = ts();
    existing.services = record.services ?? existing.services;
  } else {
    devices.set(record.id, { ...record, firstSeen: ts(), lastSeen: ts() });
    log(`Discovered: ${record.name || '(unnamed)'} [${record.id}]` +
      (record.rssi != null ? ` RSSI ${record.rssi} dBm` : ''));
  }
  renderTable();
}

function renderTable() {
  const body = $('deviceBody');
  $('count').textContent = String(devices.size);
  const hasRows = devices.size > 0;
  $('exportJsonBtn').disabled = !hasRows;
  $('exportCsvBtn').disabled = !hasRows;
  if (!hasRows) {
    body.innerHTML = '<tr class="empty"><td colspan="6">No devices yet. Start a scan — or try the simulator.</td></tr>';
    return;
  }
  body.innerHTML = '';
  for (const d of [...devices.values()].sort((a, b) => b.lastSeen.localeCompare(a.lastSeen))) {
    const tr = document.createElement('tr');
    const services = (d.services || []).map(uuidLabel).join(', ') || '—';
    tr.innerHTML =
      `<td><strong></strong></td><td><code></code></td><td></td><td></td><td></td><td></td>`;
    tr.children[0].firstChild.textContent = d.name || '(unnamed)';
    tr.children[1].firstChild.textContent = d.id;
    tr.children[2].textContent = d.rssi != null ? `${d.rssi} dBm` : '—';
    tr.children[3].textContent = services;
    tr.children[4].textContent = new Date(d.firstSeen).toLocaleTimeString();
    const btn = document.createElement('button');
    btn.textContent = 'Inspect';
    btn.addEventListener('click', () => showDetail(d));
    tr.children[5].appendChild(btn);
    body.appendChild(tr);
  }
}

function showDetail(record) {
  selectedId = record.id;
  $('detail').hidden = false;
  $('detailName').textContent = record.name || '(unnamed)';
  $('detailId').textContent = record.id;
  $('detailConnected').textContent = selectedDevice && selectedDevice.gatt.connected ? 'Yes' : 'No';
  $('disconnectBtn').disabled = !(selectedDevice && selectedDevice.gatt.connected);
  $('services').innerHTML = '';
  $('detail').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

async function connectSelected() {
  const record = devices.get(selectedId);
  if (!record) return;
  if (record.mock) {
    $('services').innerHTML = '<p>Simulated device — no real GATT connection. ' +
      'Services below are the mock advertisement data.</p>' +
      (record.services || []).map((s) => `<div class="service"><h3>${escapeHtml(uuidLabel(s))}</h3>` +
        '<p class="char">Simulated service (no characteristics).</p></div>').join('');
    log(`Simulated connect to ${record.name} (mock device)`);
    return;
  }
  if (!record.device) { log('Cannot connect: no live device handle (re-scan to pick it again).'); return; }
  try {
    setStatus('Connecting…');
    selectedDevice = record.device;
    const server = await selectedDevice.gatt.connect();
    $('detailConnected').textContent = 'Yes';
    $('disconnectBtn').disabled = false;
    log(`Connected to ${record.name || record.id}`);
    setStatus('Connected — reading services…');
    const services = await server.getPrimaryServices();
    log(`Found ${services.length} primary service(s)`);
    const container = $('services');
    container.innerHTML = '';
    for (const service of services) {
      const div = document.createElement('div');
      div.className = 'service';
      const h3 = document.createElement('h3');
      h3.textContent = uuidLabel(service.uuid);
      div.appendChild(h3);
      const chars = await service.getCharacteristics().catch(() => []);
      if (chars.length === 0) {
        const p = document.createElement('p');
        p.className = 'char';
        p.textContent = 'No readable characteristics (or access denied).';
        div.appendChild(p);
      }
      for (const ch of chars) {
        const p = document.createElement('p');
        p.className = 'char';
        const props = ['broadcast', 'read', 'writeWithoutResponse', 'write', 'notify', 'indicate',
          'authenticatedSignedWrites', 'reliableWrite', 'writableAuxiliaries']
          .filter((k) => ch.properties[k]).join(', ') || 'none';
        p.textContent = `${uuidLabel(ch.uuid)} — ${props}`;
        const readBtn = document.createElement('button');
        readBtn.textContent = 'Read value';
        readBtn.disabled = !ch.properties.read;
        readBtn.addEventListener('click', async () => {
          try {
            const value = await ch.readValue();
            const bytes = [...new Uint8Array(value.buffer)];
            const hex = bytes.map((b) => b.toString(16).padStart(2, '0')).join(' ');
            log(`Read ${uuidLabel(ch.uuid)}: ${hex} (${bytes.length} byte${bytes.length === 1 ? '' : 's'})`);
            p.textContent = `${uuidLabel(ch.uuid)} — ${props} — last value: ${hex}`;
            p.appendChild(readBtn);
          } catch (err) {
            log(`Read failed for ${uuidLabel(ch.uuid)}: ${err.message}`);
          }
        });
        p.appendChild(document.createTextNode(' '));
        p.appendChild(readBtn);
        div.appendChild(p);
      }
      container.appendChild(div);
    }
    setStatus('Connected');
  } catch (err) {
    log(`Connection failed: ${err.message}`);
    setStatus('Connection failed');
  }
}

function disconnectSelected() {
  if (selectedDevice && selectedDevice.gatt.connected) {
    selectedDevice.gatt.disconnect();
    log(`Disconnected from ${selectedDevice.name || selectedDevice.id}`);
  }
  selectedDevice = null;
  $('detailConnected').textContent = 'No';
  $('disconnectBtn').disabled = true;
  $('services').innerHTML = '';
  setStatus('Disconnected');
}

function download(filename, text, mime) {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportJson() {
  const data = { exportedAt: ts(), devices: [...devices.values()].map(stripLive) };
  download('ble-scan.json', JSON.stringify(data, null, 2), 'application/json');
  log(`Exported ${data.devices.length} device(s) as JSON`);
}

function stripLive(d) {
  const { device, ...rest } = d; // live BluetoothDevice handle is not serializable
  return rest;
}

function exportCsv() {
  const rows = [['name', 'id', 'rssi_dbm', 'services', 'first_seen', 'last_seen']];
  for (const d of devices.values()) {
    rows.push([d.name || '', d.id, d.rssi ?? '', (d.services || []).join(';'), d.firstSeen, d.lastSeen]);
  }
  const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
  download('ble-scan.csv', csv, 'text/csv');
  log(`Exported ${devices.size} device(s) as CSV`);
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// --- Simulated device (lets anyone try the UI without BLE hardware) ---
const MOCK_DEVICES = [
  { name: 'ESP32-HeartRate', services: ['0000180d-0000-1000-8000-00805f9b34fb', '0000180f-0000-1000-8000-00805f9b34fb'], rssi: -52 },
  { name: 'nRF52-EnvSensor', services: ['0000181a-0000-1000-8000-00805f9b34fb', '0000180a-0000-1000-8000-00805f9b34fb'], rssi: -67 },
  { name: 'BLE-Keyboard-01', services: ['00001812-0000-1000-8000-00805f9b34fb'], rssi: -71 },
];

function simulateDevice() {
  const mock = MOCK_DEVICES[Math.floor(Math.random() * MOCK_DEVICES.length)];
  addDevice({ id: 'mock-' + Math.random().toString(36).slice(2, 10), name: mock.name,
    services: mock.services, rssi: mock.rssi, mock: true });
  log(`Simulated discovery: ${mock.name} (mock data — no real radio involved)`);
}

function init() {
  const supported = typeof navigator !== 'undefined' && 'bluetooth' in navigator;
  const supportEl = $('support');
  if (supported) {
    supportEl.textContent = '✓ Web Bluetooth is available in this browser.';
    supportEl.classList.add('ok');
  } else {
    supportEl.textContent = '✕ Web Bluetooth is not available here — try Chrome or Edge on desktop/Android (HTTPS or localhost). The simulator still works.';
    supportEl.classList.add('no');
    $('scanBtn').disabled = true;
  }

  $('scanBtn').addEventListener('click', async () => {
    try {
      setStatus('Waiting for device picker…');
      log('Scan started — pick a device in the browser dialog.');
      const device = await navigator.bluetooth.requestDevice(parseFilters());
      device.addEventListener('gattserverdisconnected', () => {
        log(`Device disconnected: ${device.name || device.id}`);
        if (selectedDevice === device) {
          selectedDevice = null;
          $('detailConnected').textContent = 'No';
          $('disconnectBtn').disabled = true;
          setStatus('Disconnected');
        }
      });
      const services = device.uuids || [];
      addDevice({ id: device.id, name: device.name, services, device, mock: false });
      setStatus('Device picked — inspect it below, or scan again.');
    } catch (err) {
      if (err && err.name === 'NotFoundError') {
        log('Scan cancelled (no device chosen).');
        setStatus('Idle');
      } else {
        log(`Scan failed: ${err && err.message ? err.message : err}`);
        setStatus('Scan failed');
      }
    }
  });

  $('mockBtn').addEventListener('click', simulateDevice);
  $('clearBtn').addEventListener('click', () => { devices.clear(); renderTable(); log('Device list cleared.'); });
  $('exportJsonBtn').addEventListener('click', exportJson);
  $('exportCsvBtn').addEventListener('click', exportCsv);
  $('copyLogBtn').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText($('log').textContent); log('Log copied to clipboard.'); }
    catch (err) { log(`Copy failed: ${err.message}`); }
  });
  $('clearLogBtn').addEventListener('click', () => { $('log').textContent = ''; logEntries.length = 0; $('copyLogBtn').disabled = true; });
  $('connectBtn').addEventListener('click', connectSelected);
  $('disconnectBtn').addEventListener('click', disconnectSelected);
  $('closeDetailBtn').addEventListener('click', () => { $('detail').hidden = true; selectedId = null; });
  renderTable();
}

document.addEventListener('DOMContentLoaded', init);
