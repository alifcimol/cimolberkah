const PRAYERS = [
  { key: 'Fajr', name: 'Subuh' },
  { key: 'Dhuhr', name: 'Dzuhur' },
  { key: 'Asr', name: 'Ashar' },
  { key: 'Maghrib', name: 'Maghrib' },
  { key: 'Isha', name: 'Isya' },
];
const $ = id => document.getElementById(id);
const pad = n => String(n).padStart(2, '0');
const dayKey = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const hm = d => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const setStatus = t => { $('status').textContent = t; };
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch {} },
};

let times = [], tomorrowFajr = null, loadedDay = '', loading = false, remindersOn = false, ctx;
const fired = new Set();
const audio = $('adzan');

// ---------- Jadwal dari API (metode 20 = Kemenag RI) ----------
async function fetchDay(city, date) {
  const cacheKey = `times:${city.toLowerCase()}:${dayKey(date)}`;
  const dmy = `${pad(date.getDate())}-${pad(date.getMonth() + 1)}-${date.getFullYear()}`;
  const url = `https://api.aladhan.com/v1/timingsByCity/${dmy}?city=${encodeURIComponent(city)}&country=Indonesia&method=20`;
  try {
    const res = await fetch(url);
    const json = await res.json();
    if (json.code !== 200) throw new Error(typeof json.data === 'string' ? json.data : 'Kota tidak ditemukan');
    store.set(cacheKey, JSON.stringify(json.data));
    return json.data;
  } catch (err) {
    const cached = store.get(cacheKey, null);
    if (cached) return JSON.parse(cached);
    throw err;
  }
}

function toDate(base, t) {
  const [h, m] = t.split(' ')[0].split(':').map(Number);
  const d = new Date(base);
  d.setHours(h, m, 0, 0);
  return d;
}

async function load() {
  const city = $('city').value.trim() || 'Bekasi';
  loading = true;
  setStatus('Memuat jadwal...');
  const today = new Date();
  const tomorrow = new Date(today.getTime() + 864e5);
  try {
    const [d1, d2] = await Promise.all([fetchDay(city, today), fetchDay(city, tomorrow).catch(() => null)]);
    times = PRAYERS.map(p => ({ ...p, date: toDate(today, d1.timings[p.key]) }));
    tomorrowFajr = d2 ? { ...PRAYERS[0], date: toDate(tomorrow, d2.timings.Fajr) } : null;
    loadedDay = dayKey(today);
    store.set('city', city);
    $('dates').textContent = `${city}, ${today.toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}`;
    setStatus(remindersOn ? 'Pengingat aktif. Biarkan tab atau aplikasi ini tetap terbuka.' : 'Tekan "Aktifkan pengingat" supaya notifikasi dan suara adzan berjalan.');
  } catch (err) {
    times = [];
    $('list').innerHTML = '';
    $('nextName').textContent = 'Tidak ada data';
    $('countdown').textContent = '--:--:--';
    $('nextTime').textContent = '';
    setStatus(`Jadwal gagal dimuat: ${err.message}. Cek nama kota dan koneksi internetmu.`);
  } finally {
    loading = false;
  }
  tick();
}

// ---------- Tampilan ----------
function nextPrayer(now) {
  return times.find(t => t.date > now) || tomorrowFajr;
}

function tick() {
  if (!times.length) return;
  const now = new Date();
  if (dayKey(now) !== loadedDay && !loading) { load(); return; }
  const next = nextPrayer(now);
  if (next) {
    const s = Math.max(0, Math.round((next.date - now) / 1000));
    $('nextName').textContent = next.name;
    $('nextTime').textContent = `Pukul ${hm(next.date)}`;
    $('countdown').textContent = `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
  }
  $('list').innerHTML = times.map(p => {
    const cls = p === next ? 'next' : p.date < now ? 'past' : '';
    return `<li class="${cls}"><span>${p.name}</span><time>${hm(p.date)}</time></li>`;
  }).join('');
  checkReminders(now);
}

// ---------- Pengingat ----------
function checkReminders(now) {
  if (!remindersOn) return;
  const leadMin = Number($('lead').value) || 10;
  const city = $('city').value.trim() || 'Bekasi';
  for (const p of tomorrowFajr ? [...times, tomorrowFajr] : times) {
    const diff = p.date - now;
    const id = `${dayKey(p.date)}:${p.key}`;
    if (diff > 0 && diff <= leadMin * 60000 && !fired.has(id + ':pre')) {
      fired.add(id + ':pre');
      notify(`${p.name} ${Math.ceil(diff / 60000)} menit lagi`, `Adzan ${p.name} pukul ${hm(p.date)} di ${city}.`);
    }
    if (diff <= 0 && diff > -60000 && !fired.has(id + ':now')) {
      fired.add(id + ':now');
      notify(`Waktunya sholat ${p.name}`, `Sudah masuk waktu ${p.name} untuk wilayah ${city}.`);
      playAdzan(false);
    }
  }
}

function notify(title, body) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  const opts = { body, icon: 'icon-192.png', tag: title };
  const fallback = () => { try { new Notification(title, opts); } catch {} };
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.getRegistration().then(r => (r ? r.showNotification(title, opts) : fallback())).catch(fallback);
  } else fallback();
}

// ---------- Suara ----------
function beep() {
  ctx = ctx || new AudioContext();
  ctx.resume();
  [0, 0.6, 1.2].forEach(t => {
    const o = ctx.createOscillator(), g = ctx.createGain(), at = ctx.currentTime + t;
    o.frequency.value = 660;
    o.connect(g); g.connect(ctx.destination);
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(0.3, at + 0.05);
    g.gain.exponentialRampToValueAtTime(0.0001, at + 0.5);
    o.start(at); o.stop(at + 0.55);
  });
}

function playAdzan(force) {
  if (!force && !$('sound').checked) return;
  $('stop').hidden = false;
  audio.currentTime = 0;
  audio.play().catch(() => { beep(); $('stop').hidden = true; });
}

audio.addEventListener('ended', () => { $('stop').hidden = true; });
$('stop').addEventListener('click', () => { audio.pause(); audio.currentTime = 0; $('stop').hidden = true; });
$('test').addEventListener('click', () => { playAdzan(true); notify('Tes pengingat', 'Notifikasi berfungsi.'); });

// ---------- Tombol & pengaturan ----------
$('enable').addEventListener('click', async () => {
  if (remindersOn) {
    remindersOn = false;
    $('enable').textContent = 'Aktifkan pengingat';
    setStatus('Pengingat dimatikan.');
    return;
  }
  ctx = ctx || new AudioContext();
  ctx.resume();
  audio.muted = true; // buka izin suara dari browser lewat klik ini
  audio.play().then(() => { audio.pause(); audio.currentTime = 0; audio.muted = false; }).catch(() => { audio.muted = false; });
  let perm = 'denied';
  if ('Notification' in window) perm = await Notification.requestPermission();
  remindersOn = true;
  $('enable').textContent = 'Matikan pengingat';
  setStatus(perm === 'granted'
    ? 'Pengingat aktif. Biarkan tab atau aplikasi ini tetap terbuka.'
    : 'Pengingat aktif tanpa notifikasi karena izin ditolak. Suara adzan tetap berbunyi.');
});

$('cityForm').addEventListener('submit', e => { e.preventDefault(); load(); });
$('lead').addEventListener('change', () => store.set('lead', $('lead').value));
$('sound').addEventListener('change', () => store.set('sound', $('sound').checked ? '1' : '0'));

// ---------- Mulai ----------
$('city').value = store.get('city', 'Bekasi');
$('lead').value = store.get('lead', '10');
$('sound').checked = store.get('sound', '1') === '1';
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
load();
setInterval(tick, 1000);