// Snuto timelogg demo: workers log their own hours on their phone, the boss sees one list.
// Everything is stored in this browser (localStorage) under one key. Interface text is Norwegian.

const STORAGE_KEY = 'timelogg';
const WORKERS = ['Ingrid Solbakken', 'Magnus Fjellheim', 'Sofie Nordvik', 'Henrik Aasland', 'Emil Bratteli']; // made up
const WEEKDAYS = ['søn.', 'man.', 'tir.', 'ons.', 'tor.', 'fre.', 'lør.'];
const MONTHS = ['januar', 'februar', 'mars', 'april', 'mai', 'juni',
  'juli', 'august', 'september', 'oktober', 'november', 'desember'];

// The saved data looks like this:
// {
//   workers: ['Ingrid Solbakken', ...],
//   shifts:  [{ worker: 'Ingrid Solbakken', start: '2026-11-02T07:00:00.000Z', end: '2026-11-02T14:30:00.000Z' }],
//   running: { 'Ingrid Solbakken': '2026-12-01T07:15:00.000Z' },   (shifts going on right now)
//   me:      'Ingrid Solbakken'                                    (picked in "Mine timer")
// }
let state;


// ---------- Dates and hours ----------

function pad(number) {
  return String(number).padStart(2, '0');
}

// '2026-12-01' in local time. (toISOString() gives the UTC date, which is wrong around midnight.)
function localDate(date) {
  return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
}

// '2026-12': the month of the day the shift started, so a shift past midnight stays on its start date.
function monthOf(shift) {
  return localDate(new Date(shift.start)).slice(0, 7);
}

// '08:15'
function formatTime(iso) {
  const date = new Date(iso);
  return pad(date.getHours()) + ':' + pad(date.getMinutes());
}

// 'tir. 1.12.'
function formatDay(iso) {
  const date = new Date(iso);
  return WEEKDAYS[date.getDay()] + ' ' + date.getDate() + '.' + (date.getMonth() + 1) + '.';
}

// Hours in hundredths: 750 means 7,50 hours. Each shift is rounded once and totals add up
// these rounded numbers, so a total always equals the sum of the rows shown.
function hundredths(shift) {
  return Math.round((new Date(shift.end) - new Date(shift.start)) / 36000);
}

// 750 -> '7,50'
function formatHours(hundredthsOfHours) {
  return Math.floor(hundredthsOfHours / 100) + ',' + pad(hundredthsOfHours % 100);
}

// 3909000 milliseconds -> '1:05:09'
function formatElapsed(milliseconds) {
  const seconds = Math.max(0, Math.floor(milliseconds / 1000));
  return Math.floor(seconds / 3600) + ':' + pad(Math.floor(seconds / 60) % 60) + ':' + pad(seconds % 60);
}


// ---------- Seed data ----------

// Random numbers from a fixed seed (Park-Miller): the same seed always gives the same numbers.
function makeRandom(seed) {
  return function () {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647; // between 0 and 1
  };
}

// Made-up shifts from the 1st of last month up to yesterday: Monday to Saturday,
// 2-4 shifts a week per worker, starting 08:00-16:00 and lasting 4-8 hours, on the quarter hour.
function seedShifts(today) {
  const random = makeRandom(77); // 77: every worker gets 2-3 shifts in 1-4 December when reset on the demo day
  const randomWhole = max => Math.floor(random() * max); // 0, 1, ... max - 1
  const from = new Date(today.getFullYear(), today.getMonth() - 1, 1);
  const until = new Date(today.getFullYear(), today.getMonth(), today.getDate()); // today 00:00
  let monday = new Date(from.getFullYear(), from.getMonth(), from.getDate() - (from.getDay() + 6) % 7);
  const shifts = [];

  while (monday < until) {
    for (const worker of WORKERS) {
      const days = [0, 1, 2, 3, 4, 5]; // Monday to Saturday
      const count = 2 + randomWhole(3);
      for (let i = 0; i < count; i++) {
        const day = days.splice(randomWhole(days.length), 1)[0]; // take one day out of the list
        const startMinutes = 8 * 60 + 15 * randomWhole(33); // 08:00 to 16:00
        const minutes = 4 * 60 + 15 * randomWhole(17); // 4 to 8 hours
        const start = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + day, 0, startMinutes);
        const end = new Date(start.getTime() + minutes * 60 * 1000);
        // Filter after drawing the numbers, so a week gets the same shifts whatever day "today" is.
        if (start >= from && start < until) {
          shifts.push({ worker, start: start.toISOString(), end: end.toISOString() });
        }
      }
    }
    monday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 7);
  }
  return shifts;
}

function seedState() {
  return { workers: WORKERS.slice(), shifts: seedShifts(new Date()), running: {}, me: WORKERS[0] };
}


// ---------- Saving ----------

function load() {
  state = JSON.parse(localStorage.getItem(STORAGE_KEY));
  if (!state) { // first visit on this device
    state = seedState();
    save();
  }
}

function save() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}


// ---------- "Mine timer" (worker view) ----------

function renderWorker() {
  const now = new Date();
  const thisMonth = localDate(now).slice(0, 7);
  const monthName = MONTHS[now.getMonth()];
  const select = document.getElementById('worker');

  select.innerHTML = state.workers.map(name => '<option>' + name + '</option>').join('');
  select.value = state.me;
  document.getElementById('start').textContent = state.running[state.me] ? 'Stopp' : 'Start';
  document.getElementById('date').max = localDate(now); // the date picker greys out future days
  updateClock();

  const shifts = state.shifts
    .filter(shift => shift.worker === state.me && monthOf(shift) === thisMonth)
    .sort((a, b) => new Date(b.start) - new Date(a.start)); // newest first
  const rows = shifts.map(shift => `
    <tr>
      <td>${formatDay(shift.start)}</td>
      <td>${formatTime(shift.start)}–${formatTime(shift.end)}</td>
      <td class="num">${formatHours(hundredths(shift))}</td>
      <td><button type="button" class="secondary" data-index="${state.shifts.indexOf(shift)}"
        aria-label="Slett vakten ${formatDay(shift.start)}">Slett</button></td>
    </tr>`);

  document.getElementById('month-title').textContent = 'Mine vakter i ' + monthName;
  document.getElementById('my-shifts').innerHTML =
    shifts.length ? rows.join('') : `<tr><td colspan="4">Ingen vakter i ${monthName} ennå.</td></tr>`;
  document.getElementById('my-total').textContent =
    formatHours(shifts.reduce((sum, shift) => sum + hundredths(shift), 0));
}

// Runs every second: shows how long the running shift has been going.
function updateClock() {
  const start = state.running[state.me];
  document.getElementById('clock').textContent =
    start ? 'Startet ' + formatTime(start) + ' · ' + formatElapsed(Date.now() - new Date(start)) : '';
}

function startOrStop() {
  const start = state.running[state.me];
  if (start) {
    state.shifts.push({ worker: state.me, start, end: new Date().toISOString() });
    delete state.running[state.me];
  } else {
    state.running[state.me] = new Date().toISOString();
  }
  save();
  renderWorker();
}

function addShiftByHand(event) {
  event.preventDefault(); // stay on the page
  const date = document.getElementById('date').value; // '2026-12-01'
  const from = document.getElementById('from').value; // '08:00'
  const to = document.getElementById('to').value; // '15:30'
  const message = document.getElementById('form-message');
  const start = new Date(date + 'T' + from); // local time
  const end = new Date(date + 'T' + to);

  if (!date || !from || !to) {
    message.textContent = 'Fyll inn dato, start og slutt.';
  } else if (new Date(date + 'T00:00') > new Date()) {
    message.textContent = 'Datoen kan ikke være i fremtiden.';
  } else if (end <= start) {
    message.textContent = 'Slutt må være etter start.';
  } else {
    state.shifts.push({ worker: state.me, start: start.toISOString(), end: end.toISOString() });
    save();
    event.target.reset();
    message.textContent = 'Vakten er lagret.';
    renderWorker();
  }
}

function deleteShift(event) {
  const index = event.target.dataset.index;
  if (index === undefined) return; // the tap was not on a Slett button
  const shift = state.shifts[index];
  const text = formatDay(shift.start) + ' ' + formatTime(shift.start) + '–' + formatTime(shift.end);
  if (!confirm('Slette vakten ' + text + '?')) return;
  state.shifts.splice(index, 1);
  save();
  renderWorker();
}

function resetDemo() {
  if (!confirm('Nullstille demoen? Alt som er lagt inn forsvinner, og eksempeldataene kommer tilbake.')) return;
  state = seedState();
  save();
  renderWorker();
}


// ---------- Start (called from index.html) ----------

function init() {
  load();
  document.getElementById('worker').onchange = event => {
    state.me = event.target.value;
    save();
    renderWorker();
  };
  document.getElementById('start').onclick = startOrStop;
  document.getElementById('manual').onsubmit = addShiftByHand;
  document.getElementById('my-shifts').onclick = deleteShift;
  document.getElementById('reset').onclick = resetDemo;
  renderWorker();
  setInterval(updateClock, 1000);
}
