Tracker.start(function () {
	const { $, el, newId, today, growToFit, pencilButton, saved, savedConnection, saveRows, replaceRows, deleteRows, view, say, ask, askDelete, formProblem, connectionSettings, download, downloadCsv, fileName, importer, keepSyncing } = Tracker;  // the parts every tracker shares
	const STORAGE_KEY = 'certificate-tracker', CONNECTION_KEY = 'certificate-sheet';  // its own Sheet, apart from the other trackers
	const COMMON = ['ATV Safety', 'Driver\u2019s Licence', 'Fall Protection', 'Ground Disturbance', 'H2S Alive', 'Standard First Aid and CPR', 'Transportation of Dangerous Goods', 'WHMIS'];  // suggested until you've used your own
	const CALENDAR_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><rect x="4" y="5.5" width="16" height="15" rx="3"/><path d="M4 10h16M8.5 3v4M15.5 3v4"/></svg>';

	// ── What's kept on this device ───────────────

	const { data, keep } = saved(STORAGE_KEY, { certificates: {}, settings: { name: '' }, queue: [], lastSync: 0 });
	const connection = savedConnection(CONNECTION_KEY);

	// The resume parts only make sense with raiwet.ca/resume, so only its owner sees them. This just
	// keeps them out of everyone else's way; there's nothing private in them.
	const RESUME_OWNER = 'Michael Raiwet';
	const ownsResume = () => data.settings.name === RESUME_OWNER;
	// Anything already marked for the resume keeps its column, so another device never loses it
	const resumeColumn = () => ownsResume() || Object.values(data.certificates).some(c => c.onResume);
	const showResume = () => document.querySelectorAll('[data-resume]').forEach(part => { part.hidden = !ownsResume(); });

	// ── Syncing with the Sheet ───────────────────

	function changeToRows(op) {
		if (op.type === 'save') return data.certificates[op.id] && saveRows(Certificates.TABLE, Certificates.columns(resumeColumn()), [Certificates.rowFor(data.certificates[op.id], resumeColumn())]);
		if (op.type === 'delete') return deleteRows(Certificates.TABLE, 'Certificate ID', [op.id]);
		if (op.type === 'settings') return replaceRows(Certificates.SETTINGS, Certificates.SETTINGS_COLUMNS, Certificates.settingsRows(data.settings));
	}

	const syncer = ToolSync({
		tool: 'certificate-tracker', name: 'Certificate Tracker',
		data: () => data, keep,
		conn: connection,
		toOps: changeToRows,
		pull: () => [Certificates.TABLE, Certificates.SETTINGS],
		apply(tables) {
			data.certificates = syncer.merge(Certificates.fromTable(tables[Certificates.TABLE]), data.certificates);
			const settings = Certificates.settingsFrom(tables[Certificates.SETTINGS]);
			if (settings && !data.queue.some(op => op.type === 'settings')) data.settings = settings;
			else if (!settings && data.settings.name) queue({ type: 'settings' });  // a Sheet from before there was a name
		},
		everything: () => Object.keys(data.certificates).map(id => ({ type: 'save', id })).concat(data.settings.name ? [{ type: 'settings' }] : []),
		render: () => { renderAll(); },
		shown: () => connectionPart.showNudge(),
	});
	const { queue, run: sync, show: showSync } = syncer;

	// ── Views ────────────────────────────────────

	function showView() {
		for (const name of ['list', 'add']) $('view-' + name).hidden = view() !== name;
		renderAll();
		if (view() === 'add') growToFit($('notes'));
	}
	function showTab(name) {
		document.querySelector(`[name=view][value=${name}]`).checked = true;
		showView();
		scrollTo({ top: 0 });
	}
	document.querySelectorAll('[name=view]').forEach(tab => tab.addEventListener('change', showView));

	// ── Certificates ─────────────────────────────

	const GROUPS = [['expired', 'Expired'], ['soon', 'Expiring soon'], ['good', 'Up to date'], ['never', 'No expiry date']];

	function whenLine(c) {
		const state = Certificates.state(c, today());
		if (state === 'never') return c.earned ? `Earned ${c.earned}` : '';
		return `${state === 'expired' ? 'Expired' : 'Expires'} ${c.expires}, ${Certificates.howLong(Certificates.daysLeft(c, today()))}`;
	}
	function certificateRow(c, earlier) {
		const link = Certificates.safeLink(c.link), state = Certificates.state(c, today()), details = [c.issuer, c.number && `No. ${c.number}`].filter(Boolean).join(' · ');
		const calendar = el('button', { type: 'button', className: 'icon-btn', innerHTML: CALENDAR_ICON, onclick: () => toCalendar([c], c.name) });
		calendar.setAttribute('aria-label', `Add ${c.name} to calendar`);
		const renew = el('button', { type: 'button', textContent: 'Renew', onclick: () => leaveForm(() => openForm(c, true)) });
		renew.setAttribute('aria-label', `Renew ${c.name}`);
		return el('article', { className: `entry certificate ${earlier ? 'earlier' : state}` },
			el('div', {},
				el('b', { textContent: c.name }),
				whenLine(c) && el('span', { className: 'certificate-when', textContent: whenLine(c) }),
				details && el('span', { className: 'muted', textContent: details }),
				c.notes && el('span', { className: 'muted', textContent: c.notes }),
				link && el('span', {}, el('a', { href: link, target: '_blank', rel: 'noopener', textContent: 'Open the copy' }))),
			el('div', { className: 'item-buttons' },
				!earlier && c.expires && renew,
				!earlier && c.expires && state !== 'expired' && calendar,
				pencilButton(`Edit ${c.name}`, () => leaveForm(() => openForm(c)))));
	}

	function renderList() {
		const { now, earlier } = Certificates.sort(data.certificates), next = now.find(c => c.expires && c.expires >= today());
		const inState = state => now.filter(c => Certificates.state(c, today()) === state);
		const stat = (title, value, about) => el('div', {}, el('dt', { textContent: title }), el('dd', { textContent: value }), el('span', { className: 'muted', textContent: about }));
		const alerts = inState('expired').length + inState('soon').length;
		$('stats').hidden = !now.length;
		$('stats').replaceChildren(
			stat('Next to expire', next ? next.name : 'Nothing', next ? `${next.expires}, ${Certificates.howLong(Certificates.daysLeft(next, today()))}` : 'with a date coming up'),
			stat('To renew', alerts ? String(alerts) : 'None', alerts ? 'expired or expiring soon' : 'You\u2019re up to date'));
		$('certificates').replaceChildren(...(now.length ? GROUPS.flatMap(([state, title]) => {
			const list = inState(state);
			return list.length ? [el('div', { className: 'list-head' }, el('h2', { textContent: title }), el('span', { className: 'muted', textContent: list.length })), ...list.map(c => certificateRow(c))] : [];
		}) : [el('p', { className: 'muted', textContent: earlier.length ? 'Nothing current.' : 'Nothing here yet. Tap Add to put in your first certificate.' })]));
		$('past').hidden = !earlier.length;
		$('past-summary').textContent = `Earlier (${earlier.length})`;
		$('past-list').replaceChildren(...earlier.map(c => certificateRow(c, true)));
		$('list-actions').hidden = !now.length;
		$('calendar-all').disabled = !next;
		$('copy-resume').disabled = !Certificates.forResume(data.certificates, today()).length;
	}

	function toCalendar(list, name) {
		const file = Certificates.calendar(list, today(), new Date().toISOString());
		if (!file) return say('Nothing with a date coming up.');
		download(file, 'text/calendar', `${fileName(data.settings.name, name)}.ics`);
	}
	$('calendar-all').addEventListener('click', () => toCalendar(Certificates.sort(data.certificates).now, 'certificates'));
	$('copy-resume').addEventListener('click', async () => {
		const lines = Certificates.forResume(data.certificates, today());
		try {
			await navigator.clipboard.writeText(lines.join('\n'));
			say(`Copied ${lines.length === 1 ? '1 certificate' : `${lines.length} certificates`}, without numbers.`);
		} catch (e) { say('Couldn\u2019t copy. Your browser didn\u2019t allow it.'); }
	});

	// ── Add, edit and renew ──────────────────────

	let editing = null, edited = false;
	const showProblem = formProblem('certificate');
	const BOXES = { name: 'name', issuer: 'issuer', number: 'number', earned: 'earned', expires: 'expires', remind: 'remind', link: 'link', notes: 'notes' };

	// c: the certificate to change, or with renewing, the one a new one takes over from
	function openForm(c, renewing) {
		fillForm(c, renewing);
		showTab('add');
	}
	function fillForm(c, renewing) {
		editing = c && !renewing ? c.id : null;
		edited = false;
		const from = { name: '', issuer: '', number: '', earned: '', expires: '', remind: Certificates.REMIND, link: '', notes: '', onResume: false, retired: false, ...(c || {}) };
		if (renewing) Object.assign(from, { number: '', earned: today(), expires: '', link: '', retired: false });
		for (const [key, id] of Object.entries(BOXES)) $(id).value = from[key];
		if (!$('remind').value) $('remind').value = Certificates.REMIND;  // a number typed in the Sheet that isn't one of the choices
		$('on-resume').checked = from.onResume;
		$('retired').checked = from.retired;
		document.querySelectorAll('[name=good-for]').forEach(choice => { choice.checked = false; });
		if (renewing && c.earned && c.expires) {  // as long as last time, if that was a whole number of years
			const choice = [...document.querySelectorAll('[name=good-for]')].find(choice => Certificates.addYears(c.earned, Number(choice.value)) === c.expires);
			if (choice) { choice.checked = true; fillExpiry(); }
		}
		$('editing').hidden = !c;
		$('editing-name').textContent = !c ? '' : renewing ? `Renewing ${c.name}. The old one is kept under Earlier.` : `Editing ${c.name}.`;
		$('add-tab').textContent = !c ? 'Add' : renewing ? 'Renew' : 'Edit';
		$('save').textContent = editing ? 'Save changes' : 'Save';
		$('cancel-edit').hidden = !c;
		$('delete-row').hidden = !editing;
		showProblem('');
		const used = key => [...new Set(Object.values(data.certificates).map(one => one[key]).filter(Boolean))];
		const options = list => [...new Set(list)].sort((a, b) => a.localeCompare(b, 'en')).map(value => el('option', { value }));
		$('names').replaceChildren(...options([...used('name'), ...COMMON]));
		$('issuers').replaceChildren(...options(used('issuer')));
	}
	// Before the form is used for something else, ask if there's anything typed in it
	const leaveForm = action => edited ? ask('Discard what you\u2019ve typed?', action, { text: 'The certificate you were filling in hasn\u2019t been saved.', yes: 'Discard', no: 'Keep it' }) : action();

	function fillExpiry() {
		const choice = document.querySelector('[name=good-for]:checked');
		if (!choice) return;
		if (!$('earned').value) $('earned').value = today();
		$('expires').value = Certificates.addYears($('earned').value, Number(choice.value));
	}
	$('good-for').addEventListener('change', () => { edited = true; fillExpiry(); });
	$('earned').addEventListener('change', fillExpiry);
	$('expires').addEventListener('change', () => document.querySelectorAll('[name=good-for]').forEach(choice => { choice.checked = false; }));
	for (const event of ['input', 'change']) $('certificate-form').addEventListener(event, () => { edited = true; });
	$('notes').addEventListener('input', () => growToFit($('notes')));

	$('save').addEventListener('click', () => {
		const typed = {};
		for (const [key, id] of Object.entries(BOXES)) typed[key] = $(id).value.trim();
		if (!typed.name) return showProblem('Fill in the certificate\u2019s name.', $('name'));
		if (typed.earned && typed.expires && typed.expires < typed.earned) return showProblem('It can\u2019t expire before it was earned.', $('expires'));
		if (typed.link && !Certificates.safeLink(typed.link)) return showProblem('The link has to be a web address, starting with https://', $('link'));
		const before = editing && data.certificates[editing], now = new Date().toISOString();
		const certificate = { id: editing || newId(), ...typed, remind: Number(typed.remind), onResume: $('on-resume').checked, retired: $('retired').checked, logged: before ? before.logged : now, updated: now };
		if (!before || Object.keys(certificate).some(key => key !== 'updated' && certificate[key] !== before[key])) {
			data.certificates[certificate.id] = certificate;
			queue({ type: 'save', id: certificate.id });
			say(before ? 'Changes saved.' : `Saved ${certificate.name}.`);
			sync();
		}
		fillForm();
		showTab('list');
	});
	$('cancel-edit').addEventListener('click', () => leaveForm(() => { fillForm(); showTab('list'); }));
	$('delete').addEventListener('click', () => {
		const certificate = data.certificates[editing];
		if (!certificate) return;
		const change = type => { queue({ type, id: certificate.id }); renderAll(); sync(); };
		askDelete('certificate', {
			name: certificate.name,
			details: certificate.expires ? whenLine(certificate) : '',
			remove: () => { delete data.certificates[certificate.id]; change('delete'); fillForm(); showTab('list'); },
			restore: () => { data.certificates[certificate.id] = certificate; change('save'); },
		});
	});

	// ── Settings ─────────────────────────────────

	const connectionPart = connectionSettings({
		syncer,
		...connection,
		syncing: 'Your certificates are syncing', staying: 'Your certificates stay here',
	});
	$('open-settings').addEventListener('click', () => {
		connectionPart.fill();
		$('settings').showModal();
	});
	$('export').addEventListener('click', () => {
		const { now, earlier } = Certificates.sort(data.certificates);
		downloadCsv([Certificates.columns(resumeColumn()).map(column => column[0]), ...[...now, ...earlier].map(c => Certificates.rowFor(c, resumeColumn()))], `${fileName(data.settings.name, 'certificates', today())}.csv`);
	});

	// ── User ─────────────────────────────────────

	const typedName = () => $('user-name').value.replace(/\s+/g, ' ').trim();
	const showExample = () => { $('user-example').textContent = `${fileName(typedName() || 'your name', 'certificates', today())}.csv`; };
	$('user-name').addEventListener('input', showExample);
	$('open-user').addEventListener('click', () => {
		$('user-name').value = data.settings.name;
		showExample();
		$('user').showModal();
	});
	$('user-form').addEventListener('submit', e => {
		e.preventDefault();
		$('user').close();
		if (typedName() === data.settings.name) return;
		data.settings = { ...data.settings, name: typedName() };
		queue({ type: 'settings' });
		say(data.settings.name ? 'Name saved.' : 'Name cleared.');
		renderAll();
		sync();
	});

	// ── Importing ────────────────────────────────

	const showImport = importer(async ([file]) => {
		if (file.size > 5e6) return showImport('That file is too big to import.');
		let found;
		try { found = Certificates.readCSV(await file.text(), data.certificates, newId, new Date().toISOString()); } catch (e) { return showImport('Couldn\u2019t read that file.'); }
		if (found.error) return showImport(found.error);
		const { fresh, repeats, badDate } = found, count = n => n === 1 ? '1 certificate' : `${n} certificates`;
		const more = [repeats && `Skipping ${repeats} you already have.`, badDate && `${badDate === 1 ? '1 has a date' : `${badDate} have dates`} I couldn\u2019t read, left blank.`].filter(Boolean).join(' ');
		if (!fresh.length) return showImport('Nothing new to import.', { more });
		showImport(`Found ${count(fresh.length)} in ${file.name}.`, { more, run() {
			for (const certificate of fresh) { data.certificates[certificate.id] = certificate; queue({ type: 'save', id: certificate.id }, true); }
			keep();
			renderAll();
			sync();
			showImport(`Imported ${count(fresh.length)}.`);
		} });
	});

	// ── Starting up ──────────────────────────────

	function renderAll() {
		showResume();
		if (view() === 'list') renderList();
	}

	fillForm();
	showView();
	showSync();
	sync();
	keepSyncing(syncer, () => data.lastSync);
	document.addEventListener('visibilitychange', () => { if (!document.hidden) renderAll(); });  // a new day may have started
});
