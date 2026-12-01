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

// What "Oversikt" shows right now (not saved)
let bossMonth = currentMonth(); // '2026-12'
let bossWorker = null; // the worker whose shifts are listed under the table


// ---------- Dates and hours ----------

function pad(number) {
  return String(number).padStart(2, '0');
}

// '2026-12-01' in local time. (toISOString() gives the UTC date, which is wrong around midnight.)
function localDate(date) {
  return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
}

// '2026-12' for today
function currentMonth() {
  return localDate(new Date()).slice(0, 7);
}

// '2026-12': the month of the day the shift started, so a shift past midnight stays on its start date.
function monthOf(shift) {
  return localDate(new Date(shift.start)).slice(0, 7);
}

// '2026-11' -> 'november 2026'
function monthLabel(month) {
  return MONTHS[Number(month.slice(5)) - 1] + ' ' + month.slice(0, 4);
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

// '08:15' for today, 'man. 30.11. 22:00' for an earlier day
function sinceText(iso) {
  const today = localDate(new Date(iso)) === localDate(new Date());
  return (today ? '' : formatDay(iso) + ' ') + formatTime(iso);
}

// '01.12.2026', a date Norwegian Excel understands
function csvDate(iso) {
  const date = new Date(iso);
  return pad(date.getDate()) + '.' + pad(date.getMonth() + 1) + '.' + date.getFullYear();
}

// Hours in hundredths: 750 means 7,50 hours. Each shift is rounded once and totals add up
// these rounded numbers, so a total always equals the sum of the rows shown.
function hundredths(shift) {
  return Math.round((new Date(shift.end) - new Date(shift.start)) / 36000);
}

function totalHundredths(shifts) {
  return shifts.reduce((sum, shift) => sum + hundredths(shift), 0);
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


// ---------- Looking up shifts ----------

// One worker's shifts in one month ('2026-12'), newest first.
function shiftsFor(worker, month) {
  return state.shifts
    .filter(shift => shift.worker === worker && monthOf(shift) === month)
    .sort((a, b) => new Date(b.start) - new Date(a.start));
}

// Months that have shifts, plus this month, newest first: ['2026-12', '2026-11']
function monthsWithShifts() {
  const months = new Set(state.shifts.map(monthOf));
  months.add(currentMonth());
  return [...months].sort().reverse();
}

// Each worker's shifts in one month, plus all of them together (for "Oversikt", the CSV and the PDF).
function monthSummary(month) {
  const perWorker = state.workers.map(worker => ({ worker, shifts: shiftsFor(worker, month) }));
  return { perWorker, allShifts: perWorker.flatMap(row => row.shifts) };
}

// One table row for a shift. "Mine timer" adds a Slett button.
function shiftRow(shift, withDelete) {
  const deleteCell = withDelete
    ? `<td><button type="button" class="secondary" data-index="${state.shifts.indexOf(shift)}"
        aria-label="Slett vakten ${formatDay(shift.start)}">Slett</button></td>`
    : '';
  return `
    <tr>
      <td>${formatDay(shift.start)}</td>
      <td>${formatTime(shift.start)}–${formatTime(shift.end)}</td>
      <td class="num">${formatHours(hundredths(shift))}</td>
      ${deleteCell}
    </tr>`;
}


// ---------- "Mine timer" (worker view) ----------

function renderWorker() {
  const monthName = MONTHS[new Date().getMonth()];
  const shifts = shiftsFor(state.me, currentMonth());
  const select = document.getElementById('worker');

  select.innerHTML = state.workers.map(name => '<option>' + name + '</option>').join('');
  select.value = state.me;
  document.getElementById('start').textContent = state.running[state.me] ? 'Stopp' : 'Start';
  document.getElementById('date').max = localDate(new Date()); // the date picker greys out future days
  updateClock();

  document.getElementById('month-title').textContent = 'Mine vakter i ' + monthName;
  document.getElementById('my-shifts').innerHTML = shifts.length
    ? shifts.map(shift => shiftRow(shift, true)).join('')
    : `<tr><td colspan="4" class="empty">Ingen vakter i ${monthName} ennå.</td></tr>`;
  document.getElementById('my-total').textContent = formatHours(totalHundredths(shifts));
}

// Runs every second: shows how long the running shift has been going (0:00:00 when none is).
function updateClock() {
  const start = state.running[state.me];
  const elapsed = start ? Date.now() - new Date(start) : 0;
  document.getElementById('clock').classList.toggle('running', Boolean(start));
  document.getElementById('elapsed').textContent = formatElapsed(elapsed);
  document.getElementById('since').textContent = start ? 'Startet ' + sinceText(start) : '';
  document.getElementById('clock-hint').hidden = elapsed < 12 * 3600 * 1000; // over 12 hours: probably forgotten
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
  render();
}

function addShiftByHand(event) {
  event.preventDefault(); // stay on the page
  const date = document.getElementById('date').value; // '2026-12-01'
  const from = document.getElementById('from').value; // '08:00'
  const to = document.getElementById('to').value; // '15:30'
  const message = document.getElementById('form-message');
  const start = new Date(date + 'T' + from); // local time
  const end = new Date(date + 'T' + to);
  let error = '';

  if (!date || !from || !to) {
    error = 'Fyll inn dato, start og slutt.';
  } else if (new Date(date + 'T00:00') > new Date()) {
    error = 'Datoen kan ikke være i fremtiden.';
  } else if (end <= start) {
    error = 'Slutt må være etter start.';
  }

  message.classList.toggle('error', error !== ''); // errors show in red
  if (error) {
    message.textContent = error;
    return;
  }
  state.shifts.push({ worker: state.me, start: start.toISOString(), end: end.toISOString() });
  save();
  event.target.reset();
  message.textContent = 'Vakten er lagret.';
  render();
}

function deleteShift(event) {
  const index = event.target.dataset.index;
  if (index === undefined) return; // the tap was not on a Slett button
  const shift = state.shifts[index];
  const text = formatDay(shift.start) + ' ' + formatTime(shift.start) + '–' + formatTime(shift.end);
  if (!confirm('Slette vakten ' + text + '?')) return;
  state.shifts.splice(index, 1);
  save();
  render();
}


// ---------- "Oversikt" (boss view) ----------

function renderBoss() {
  // Who has a shift running right now
  const atWork = state.workers.filter(worker => state.running[worker]);
  document.getElementById('at-work').innerHTML = atWork.length
    ? atWork.map(worker => `<li>${worker} <span class="when">siden ${sinceText(state.running[worker])}</span></li>`).join('')
    : '<li class="empty">Ingen er på jobb nå.</li>';

  const months = monthsWithShifts();
  if (!months.includes(bossMonth)) bossMonth = currentMonth(); // e.g. its last shift was deleted
  const select = document.getElementById('month');
  select.innerHTML = months.map(month => `<option value="${month}">${monthLabel(month)}</option>`).join('');
  select.value = bossMonth;

  // One row per worker, and a total row that adds up the same numbers
  const { perWorker, allShifts } = monthSummary(bossMonth);
  document.getElementById('boss-rows').innerHTML = perWorker.map(({ worker, shifts }) => `
    <tr data-worker="${worker}"${worker === bossWorker ? ' class="selected"' : ''}>
      <td><button type="button" class="link" aria-pressed="${worker === bossWorker}">${worker}</button></td>
      <td class="num">${shifts.length}</td>
      <td class="num">${formatHours(totalHundredths(shifts))}</td>
    </tr>`).join('');
  document.getElementById('boss-count').textContent = allShifts.length;
  document.getElementById('boss-total').textContent = formatHours(totalHundredths(allShifts));

  // The shifts of the worker tapped in the table
  const details = document.getElementById('boss-details');
  details.hidden = !bossWorker;
  if (bossWorker) {
    const shifts = shiftsFor(bossWorker, bossMonth);
    document.getElementById('details-title').textContent = bossWorker + ', ' + monthLabel(bossMonth);
    document.getElementById('details-rows').innerHTML = shifts.length
      ? shifts.map(shift => shiftRow(shift, false)).join('')
      : '<tr><td colspan="3" class="empty">Ingen vakter denne måneden.</td></tr>';
    document.getElementById('details-total').textContent = formatHours(totalHundredths(shifts));
  }
}

function pickWorkerRow(event) {
  const row = event.target.closest('tr');
  if (!row) return;
  bossWorker = bossWorker === row.dataset.worker ? null : row.dataset.worker; // tap again to hide
  renderBoss();
  if (bossWorker) document.getElementById('boss-details').scrollIntoView({ block: 'nearest' });
}

// The spreadsheet for one month: the same summary as "Oversikt" on top, then every shift.
// Semicolons, decimal commas and a UTF-8 BOM at the start, so a Norwegian Excel opens it
// with the right columns and numbers.
function csvText(month) {
  const { perWorker, allShifts } = monthSummary(month);
  const lines = ['Snuto – timer for ' + monthLabel(month), ''];

  // Summary: one row per worker and a Sum row, like the table in "Oversikt"
  lines.push('Navn;Vakter;Timer');
  for (const { worker, shifts } of perWorker) {
    lines.push([worker, shifts.length, formatHours(totalHundredths(shifts))].join(';'));
  }
  lines.push(['Sum', allShifts.length, formatHours(totalHundredths(allShifts))].join(';'), '');

  // Every shift, grouped by worker, oldest first
  lines.push('Navn;Dato;Start;Slutt;Timer');
  for (const { worker, shifts } of perWorker) {
    for (const shift of shifts.slice().reverse()) {
      lines.push([worker, csvDate(shift.start), formatTime(shift.start), formatTime(shift.end),
        formatHours(hundredths(shift))].join(';'));
    }
  }
  return '﻿' + lines.join('\r\n') + '\r\n';
}

function downloadCsv() {
  const url = URL.createObjectURL(new Blob([csvText(bossMonth)], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'timer-' + bossMonth + '.csv';
  document.body.append(link); // some browsers only download from a link that is on the page
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000); // give the download time to start
}

// The month as a report for paper or PDF: the summary on top, then each worker's shifts, oldest first.
function reportHtml(month) {
  const { perWorker, allShifts } = monthSummary(month);
  const summaryRows = perWorker.map(({ worker, shifts }) => `
    <tr><td>${worker}</td><td class="num">${shifts.length}</td><td class="num">${formatHours(totalHundredths(shifts))}</td></tr>`);
  const workerSections = perWorker.filter(row => row.shifts.length).map(({ worker, shifts }) => `
    <section>
      <h2>${worker}</h2>
      <table>
        <thead><tr><th>Dato</th><th>Tid</th><th class="num">Timer</th></tr></thead>
        <tbody>${shifts.slice().reverse().map(shift => shiftRow(shift, false)).join('')}</tbody>
        <tfoot><tr><th colspan="2">Sum</th><td class="num">${formatHours(totalHundredths(shifts))}</td></tr></tfoot>
      </table>
    </section>`);
  return `
    <h1>Snuto – timer for ${monthLabel(month)}</h1>
    <table>
      <thead><tr><th>Navn</th><th class="num">Vakter</th><th class="num">Timer</th></tr></thead>
      <tbody>${summaryRows.join('')}</tbody>
      <tfoot><tr><th>Sum</th><td class="num">${allShifts.length}</td><td class="num">${formatHours(totalHundredths(allShifts))}</td></tr></tfoot>
    </table>
    ${workerSections.join('')}
    <p>Demo: tallene er oppdiktet og lagres bare på denne enheten.</p>`;
}

// Opens the phone's print screen, where the report can also be saved as a PDF.
function printReport() {
  document.getElementById('report').innerHTML = reportHtml(bossMonth);
  window.print();
}


// ---------- Both views ----------

// Draw both views, so a change shows in both.
function render() {
  renderWorker();
  renderBoss();
}

function showView(view) { // 'worker' or 'boss'
  for (const name of ['worker', 'boss']) {
    document.getElementById(name + '-view').hidden = name !== view;
    document.getElementById('tab-' + name).setAttribute('aria-pressed', name === view);
  }
}

function resetDemo() {
  if (!confirm('Nullstille demoen? Alt som er lagt inn forsvinner, og eksempeldataene kommer tilbake.')) return;
  state = seedState();
  save();
  render();
}


// ---------- Start (called from index.html) ----------

function init() {
  load();
  document.getElementById('tab-worker').onclick = () => showView('worker');
  document.getElementById('tab-boss').onclick = () => showView('boss');
  document.getElementById('worker').onchange = event => {
    state.me = event.target.value;
    save();
    renderWorker();
  };
  document.getElementById('start').onclick = startOrStop;
  document.getElementById('manual').onsubmit = addShiftByHand;
  document.getElementById('my-shifts').onclick = deleteShift;
  document.getElementById('month').onchange = event => {
    bossMonth = event.target.value;
    renderBoss();
  };
  document.getElementById('boss-rows').onclick = pickWorkerRow;
  document.getElementById('download').onclick = downloadCsv;
  document.getElementById('print').onclick = printReport;
  document.getElementById('reset').onclick = resetDemo;
  render();
  setInterval(updateClock, 1000);
}
