// The Certificate Tracker's tests
import { readFile } from 'node:fs/promises';
import { test, expect, trackerTests, stored, sheet, connect } from './.site/tests/kit/common.mjs';

const all = async page => Object.values((await stored(page, 'certificate-tracker'))?.certificates || {});
const names = async page => (await all(page)).map(c => c.name);
const DAY = 86400000, inDays = days => new Date(Date.now() + days * DAY).toISOString().slice(0, 10);
async function add(page, name, { earned = '', expires = '', resume = false } = {}) {
	await page.click('label:has(input[value="add"])');
	await page.fill('#name', name);
	await page.fill('#earned', earned);
	await page.fill('#expires', expires);
	if (resume) await page.check('#on-resume');
	await page.click('#save');
	await expect(page.locator('#view-list')).toBeVisible();
}

async function setName(page, name) {
	await page.click('#open-user');
	await page.fill('#user-name', name);
	await page.click('#user-save');
}

trackerTests({ name: 'Certificate Tracker', store: 'certificate-tracker', backup: 'safety', add, labels: names });

test('what needs renewing comes first', async ({ page }) => {
	await page.goto('./');
	await add(page, 'Never');
	await add(page, 'Fine', { expires: inDays(800) });
	await add(page, 'Soon', { expires: inDays(40) });
	await add(page, 'Late', { expires: inDays(-40) });
	await expect(page.locator('#certificates h2')).toHaveText(['Expired', 'Expiring soon', 'Up to date', 'No expiry date']);
	await expect(page.locator('#certificates .certificate b')).toHaveText(['Late', 'Soon', 'Fine', 'Never']);
	await expect(page.locator('#stats')).toContainText('Soon');
});

test('"good for" works out the expiry, leap days included', async ({ page }) => {
	await page.goto('./');
	await page.click('label:has(input[value="add"])');
	await page.fill('#earned', '2028-02-29');
	await page.click('label:has(input[name="good-for"][value="3"])');
	await expect(page.locator('#expires')).toHaveValue('2031-02-28');
	await page.click('label:has(input[name="good-for"][value="3"])');  // again: unpicked
	await expect(page.locator('[name="good-for"]:checked')).toHaveCount(0);
});

test('renewing keeps the old one under Earlier', async ({ page }) => {
	await page.goto('./');
	await add(page, 'H2S Alive', { earned: '2023-12-16', expires: '2026-12-16' });
	await page.click('button:text-is("Renew")');
	await expect(page.locator('[name="good-for"][value="3"]')).toBeChecked();  // as long as last time
	await page.fill('#earned', '2026-12-16');
	await expect(page.locator('#expires')).toHaveValue('2029-12-16');
	await page.click('#save');
	expect(await names(page)).toHaveLength(2);
	await expect(page.locator('#certificates .certificate')).toHaveCount(1);
	await expect(page.locator('#certificates')).toContainText('2029-12-16');
	await expect(page.locator('#past-summary')).toHaveText('Earlier (1)');
});

test('the calendar file has a renewal day and an expiry day', async ({ page }) => {
	await page.goto('./');
	await add(page, 'First Aid, CPR', { expires: '2099-05-25' });
	const [file] = await Promise.all([page.waitForEvent('download'), page.click('#calendar-all')]);
	const text = await readFile(await file.path(), 'utf8');
	expect(text.match(/BEGIN:VEVENT/g)).toHaveLength(2);
	expect(text).toContain('DTSTART;VALUE=DATE:20990224\r\n');  // 90 days before
	expect(text).toContain('DTSTART;VALUE=DATE:20990525\r\nDTEND;VALUE=DATE:20990526\r\n');
	expect(text).toContain('SUMMARY:Renew First Aid\\, CPR');
	expect(text.split('\r\n').every(line => Buffer.byteLength(line) <= 75)).toBe(true);
});

test('the resume gets only what\u2019s ticked and current, without numbers', async ({ page, context }) => {
	await context.grantPermissions(['clipboard-read', 'clipboard-write']);
	await page.goto('./');
	await setName(page, 'Michael Raiwet');
	await add(page, 'WHMIS', { resume: true });
	await add(page, 'H2S Alive', { expires: '2099-12-16', resume: true });
	await add(page, 'Old ticket', { expires: '2020-01-01', resume: true });
	await add(page, 'Not on it');
	await page.click('#copy-resume');
	await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('\t\t\t{ text: "H2S Alive", note: "Expires: 2099-12-16" },\n\t\t\t"WHMIS",');
});

test('imports a CSV, and skips what\u2019s already here', async ({ page }) => {
	await page.goto('./');
	const file = { name: 'c.csv', mimeType: 'text/csv', buffer: Buffer.from('Certificate,Expires,On resume\nH2S Alive,2029-12-16,Yes\nWHMIS,,Yes\n') };
	for (const said of ['Found 2 certificates', 'Nothing new']) {
		await page.click('#open-settings');
		await page.setInputFiles('#import-file', file);
		await expect(page.locator('#import-text')).toContainText(said);
		if (said.startsWith('Found')) await page.click('#import-go');
		await page.click('#import-dialog [data-close]');
		await page.click('#settings [data-close]');
	}
	expect((await names(page)).sort()).toEqual(['H2S Alive', 'WHMIS']);
	expect((await all(page)).every(c => c.onResume)).toBe(true);
});

test('a link that isn\u2019t a web address is refused', async ({ page }) => {
	await page.goto('./');
	await page.click('label:has(input[value="add"])');
	await page.fill('#name', 'Linked');
	await page.fill('#link', 'javascript:alert(1)');
	await page.click('#save');
	await expect(page.locator('#certificate-status')).toContainText('web address');
	expect(await names(page)).toEqual([]);
});

test('the resume parts are only there for Michael Raiwet, exactly', async ({ page }) => {
	await page.goto('./');
	await add(page, 'WHMIS');
	const shown = async () => {
		const button = await page.locator('#copy-resume').isVisible();
		await page.click('#open-guide');
		const guide = /resume/i.test(await page.locator('#guide').innerText());  // its list of topics too
		await page.click('#guide [data-close]');
		await page.click('label:has(input[value="add"])');
		const box = await page.locator('#on-resume').isVisible();
		await page.click('label:has(input[value="list"])');
		return [button, guide, box];
	};
	expect(await shown()).toEqual([false, false, false]);
	for (const name of ['michael raiwet', 'Michael Raiwet Jr', 'Mike']) { await setName(page, name); expect(await shown(), name).toEqual([false, false, false]); }
	await setName(page, 'Michael Raiwet');
	expect(await shown()).toEqual([true, true, true]);
	await page.reload();
	expect(await shown()).toEqual([true, true, true]);
	await setName(page, 'Someone Else');
	expect(await shown()).toEqual([false, false, false]);
});

test('files are named for the user', async ({ page }) => {
	await page.goto('./');
	await add(page, 'H2S Alive', { expires: '2099-12-16' });
	const name = async (...clicks) => {
		for (const button of clicks.slice(0, -1)) await page.click(button);
		const [file] = await Promise.all([page.waitForEvent('download'), page.click(clicks.at(-1))]);
		return file.suggestedFilename();
	};
	expect(await name('#calendar-all')).toBe('certificates.ics');
	await setName(page, 'Zoé  O’Neil');
	expect(await name('#calendar-all')).toBe('zoe-o-neil-certificates.ics');
	expect(await name('#open-settings', '#export')).toMatch(/^zoe-o-neil-certificates-\d{4}-\d\d-\d\d\.csv$/);
});

test('the name and the resume ticks reach another device, and others get no resume column', async ({ page, device }) => {
	await sheet.reset();
	const key = await sheet.key();
	await page.goto('./');
	await connect(page, key);
	await add(page, 'Plain');
	await expect.poll(async () => JSON.stringify(await sheet.dump()), { timeout: 15000 }).toContain('Plain');
	expect(JSON.stringify(await sheet.dump())).not.toContain('On resume');
	await setName(page, 'Michael Raiwet');
	await add(page, 'Ticked', { resume: true });
	await expect.poll(async () => JSON.stringify(await sheet.dump()), { timeout: 15000 }).toContain('Ticked');
	const other = await device();
	await other.goto('./');
	await connect(other, key);
	await expect(other.locator('#copy-resume')).toBeVisible();
	expect((await all(other)).filter(c => c.onResume).map(c => c.name)).toEqual(['Ticked']);
});
