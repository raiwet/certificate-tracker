// ═════════════════════════════════════════════
// Certificates as data: Sheet rows, what's expiring, calendar files and resume lines. Nothing here touches the page.
// ═════════════════════════════════════════════
const Certificates = (function () {
	const TABLE = 'Certificates';
	const COLUMNS = [
		['Certificate ID', '@'], ['Certificate', '@'], ['Issued by', '@'], ['Number', '@'], ['Earned', 'yyyy-mm-dd'], ['Expires', 'yyyy-mm-dd'],
		['Remind days', 'General'], ['Link', '@'], ['Notes', '@'], ['On resume', '@'], ['Not renewing', '@'], ['Logged', '@'], ['Updated', '@'],
	];
	const SETTINGS = 'Certificate settings', SETTINGS_COLUMNS = [['Setting', '@'], ['Value', '@']];
	const RESUME = COLUMNS.findIndex(column => column[0] === 'On resume');
	const REMIND = 90;  // days before, unless you pick another

	// Days are counted at noon UTC, so a clock change never adds or drops one
	const dayNumber = date => Date.parse(date + 'T12:00Z') / 86400000;
	const fromDayNumber = number => new Date(number * 86400000).toISOString().slice(0, 10);
	const addDays = (date, days) => fromDayNumber(dayNumber(date) + days);
	// Feb 29 and three years is Feb 28
	function addYears(date, years) {
		const [year, month, day] = date.split('-').map(Number), last = new Date(Date.UTC(year + years, month, 0)).getUTCDate();
		return `${year + years}-${String(month).padStart(2, '0')}-${String(Math.min(day, last)).padStart(2, '0')}`;
	}
	const isDate = text => /^\d{4}-\d{2}-\d{2}$/.test(text) && !isNaN(dayNumber(text)) && fromDayNumber(dayNumber(text)) === text;
	// A web address that's safe to link to, or ''
	function safeLink(text) {
		try { const url = new URL(text); return /^https?:$/.test(url.protocol) ? url.href : ''; } catch (e) { return ''; }
	}

	// ── To and from the Sheet ────────────────────

	const row = c => [c.id, c.name, c.issuer, c.number, c.earned, c.expires, c.remind, c.link, c.notes, c.onResume ? 'Yes' : '', c.retired ? 'Yes' : '', c.logged, c.updated];

	// The resume column is left out for anyone who doesn't use it. shown: whether it's in use
	const columns = shown => shown ? COLUMNS : COLUMNS.filter((column, i) => i !== RESUME);
	const rowFor = (c, shown) => shown ? row(c) : row(c).filter((cell, i) => i !== RESUME);

	const settingsRows = settings => [['Name', settings.name]];
	// null when there's nothing there yet
	function settingsFrom(table) {
		const found = table && table.rows && table.rows.find(([setting]) => setting === 'Name');
		return found ? { name: String(found[1] === null || found[1] === undefined ? '' : found[1]) } : null;
	}

	function fromTable(table) {
		const certificates = {};
		if (!table || !table.rows) return certificates;
		const at = {};
		table.headers.forEach((name, i) => { at[name] = i; });
		for (const r of table.rows) {
			const get = name => at[name] === undefined || r[at[name]] === null || r[at[name]] === undefined ? '' : String(r[at[name]]);
			const date = name => { const text = get(name).slice(0, 10); return isDate(text) ? text : ''; };
			const yes = name => /^(yes|y|true|1)$/i.test(get(name).trim());
			const id = get('Certificate ID').trim(), name = get('Certificate').trim();
			if (!id || !name) continue;
			certificates[id] = {
				id, name, issuer: get('Issued by'), number: get('Number'), earned: date('Earned'), expires: date('Expires'), remind: Number(get('Remind days')) || REMIND,
				link: get('Link'), notes: get('Notes'), onResume: yes('On resume'), retired: yes('Not renewing'), logged: get('Logged'), updated: get('Updated'),
			};
		}
		return certificates;
	}

	// ── Working things out ───────────────────────

	const daysLeft = (c, today) => dayNumber(c.expires) - dayNumber(today);
	const state = (c, today) => !c.expires ? 'never' : daysLeft(c, today) < 0 ? 'expired' : daysLeft(c, today) <= c.remind ? 'soon' : 'good';
	const sameName = name => name.trim().toLowerCase().replace(/\s+/g, ' ');

	// The newest of each name is the one that counts. Older ones, and those not being renewed, are earlier.
	function sort(certificates) {
		const newest = {}, all = Object.values(certificates);
		const age = c => [c.earned || c.expires, c.expires || '9999', c.logged].join(' ');  // what's earned last, then what lasts longest
		for (const c of all) { const name = sameName(c.name); if (!newest[name] || age(c) > age(newest[name])) newest[name] = c; }
		const now = all.filter(c => newest[sameName(c.name)] === c && !c.retired);
		const bySoonest = (a, b) => (a.expires || '9999').localeCompare(b.expires || '9999') || a.name.localeCompare(b.name, 'en');
		return { now: now.sort(bySoonest), earlier: all.filter(c => !now.includes(c)).sort((a, b) => age(b).localeCompare(age(a))) };
	}

	// "in 12 days", "in 5 months", "in 2 years"; and the same for the past
	function howLong(days) {
		const n = Math.abs(days), say = (count, one) => `${count} ${one}${count === 1 ? '' : 's'}`;
		if (n === 0) return 'today';
		const text = n < 60 ? say(n, 'day') : n < 700 ? say(Math.floor(n / 30.44), 'month') : say(Math.floor(n / 365.25 * 2) / 2, 'year').replace('.5', '½');
		return days > 0 ? `in ${text}` : `${text} ago`;
	}

	// ── A calendar file ──────────────────────────
	// Two all-day events each: time to renew, and the day it expires. All-day events work in every
	// calendar; alarms inside a file don't (Google drops them).

	const plain = text => String(text).replace(/\\/g, '\\\\').replace(/([;,])/g, '\\$1').replace(/\r?\n/g, '\\n');
	// Lines can be 75 bytes at most; longer ones carry on after a space
	function fold(line) {
		const encoder = new TextEncoder(), lines = [];
		let part = '', size = 0;
		for (const character of line) {
			const bytes = encoder.encode(character).length;
			if (size + bytes > 74) { lines.push(part); part = ' '; size = 1; }
			part += character;
			size += bytes;
		}
		return [...lines, part].join('\r\n');
	}
	function calendar(list, today, now) {
		const stamp = now.replace(/[-:]|\.\d+/g, ''), compact = date => date.replace(/-/g, ''), events = [];
		const add = (c, kind, date, summary, about) => events.push('BEGIN:VEVENT', `UID:${c.id}-${kind}@raiwet.ca`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${compact(date)}`, `DTEND;VALUE=DATE:${compact(addDays(date, 1))}`,
			`SUMMARY:${plain(summary)}`, `DESCRIPTION:${plain(about)}`, 'TRANSP:TRANSPARENT', 'END:VEVENT');
		for (const c of list) {
			if (!c.expires || c.expires < today) continue;
			const about = [c.issuer && `Issued by ${c.issuer}`, `Expires ${c.expires}`].filter(Boolean).join('\n'), renew = addDays(c.expires, -c.remind);
			add(c, 'renew', renew > today ? renew : today, `Renew ${c.name}`, about);
			add(c, 'expires', c.expires, `${c.name} expires`, about);
		}
		return events.length ? ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//raiwet.ca//Certificate Tracker//EN', 'CALSCALE:GREGORIAN', ...events, 'END:VCALENDAR'].map(fold).join('\r\n') + '\r\n' : '';
	}

	// ── For the resume ───────────────────────────
	// Lines for the Certificates section of the resume's resume.js. No numbers or notes, and nothing that's expired.

	const quoted = text => `"${text.replace(/\\/g, '\\\\').replace(/"/g, '”')}"`;
	const forResume = (certificates, today) => sort(certificates).now.filter(c => c.onResume && state(c, today) !== 'expired')
		.sort((a, b) => a.name.localeCompare(b.name, 'en'))
		.map(c => '\t\t\t' + (c.expires ? `{ text: ${quoted(c.name)}, note: "Expires: ${c.expires}" },` : `${quoted(c.name)},`));

	// ── Importing a CSV ──────────────────────────
	// The same columns as the Sheet and Export. Any already here (same name and dates) are skipped.

	function readCSV(text, certificates, newId, now) {
		const [headers, ...rows] = Tracker.parseCSV(text);
		const names = COLUMNS.map(column => column[0]), known = (headers || []).map(header => names.find(name => name.toLowerCase() === header.trim().toLowerCase()) || header);
		if (!known.includes('Certificate')) return { error: 'The first row needs column names, with at least Certificate. The Guide shows how.' };
		const id = known.indexOf('Certificate ID');
		const found = Object.values(fromTable({ headers: ['Certificate ID', ...known.map((name, i) => i === id ? '' : name)], rows: rows.map(cells => [newId(), ...cells]) }));
		const same = c => [sameName(c.name), c.earned, c.expires].join('|'), have = new Set(Object.values(certificates).map(same)), fresh = [];
		for (const c of found) if (!have.has(same(c))) { have.add(same(c)); fresh.push({ ...c, logged: c.logged || now, updated: now }); }
		const badDate = rows.filter(cells => ['Earned', 'Expires'].some(name => { const text = (cells[known.indexOf(name)] || '').trim(); return text && !isDate(text.slice(0, 10)); })).length;
		return { fresh, repeats: found.length - fresh.length, badDate };
	}

	return { TABLE, COLUMNS, SETTINGS, SETTINGS_COLUMNS, REMIND, columns, rowFor, settingsRows, settingsFrom, addDays, addYears, safeLink, fromTable, daysLeft, state, sort, howLong, calendar, forResume, readCSV };
})();
