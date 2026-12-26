# Certificate Tracker

Certificates, tickets and licences: when each was earned, when it expires and what needs renewing next, with calendar reminders and a list to copy into a resume. Saves on the device first, then to its own Google Sheet.

Live at **[raiwet.ca/certificate-tracker](https://raiwet.ca/certificate-tracker/)**, served by GitHub Pages from `docs/`.

## Before relying on it

- **Dates are only as good as what's typed in.** The certificate itself, or whoever issued it, has the last word on when it expires.
- **It can't remind you while it's closed.** Add the calendar reminders. If a date changes, delete the old events first.
- **It isn't proof of anything.** An employer will want the certificate.
- **What's only on the device can be lost.** An iPhone's or iPad's browser can erase it after about a week without a visit, unless the tool's on the Home Screen, which keeps a separate copy of its own. Connect a Sheet, or save a backup.
- **Anyone with the Sheet's address and key, or its connection link, can read and change what's in it.** Treat them like a password.

## Files

| File | What it is |
| --- | --- |
| `docs/index.html` | The page |
| `docs/assets/css/style.css` | This tool's own styles |
| `docs/assets/js/certificates.js` | Certificates as data: Sheet rows, what's expiring, calendar files and resume lines |
| `docs/assets/js/app.js` | The page itself |
| `docs/assets/svg/icon.svg`, `docs/assets/png/icon.png` | Its icon (the PNG is for home screens) |

## Shared files

It also loads files shared by all the tools from the main site (raiwet.github.io), by
dated release. This one uses **2026-12-25-2**:

- `/projects/assets/css/2026-12-25-2/tool.css` and `scroll.css`: the base look and scroll bars
- `/projects/assets/js/2026-12-25-2/look.js`: the site's look when opened from raiwet.ca
- `/projects/assets/js/2026-12-25-2/sheet-script.gs`: the script its Google Sheet runs

To move it to a newer release, change `2026-12-25-2` in `docs/index.html` and check the
tool still looks and works right. Details are in the main site's
`docs/projects/assets/js/README.md`.

Your data is saved in the browser on raiwet.ca, so it isn't affected by which repo
serves the page.

## Tests

The tests check that it opens without errors, saves on the device (in the browser's database), syncs to a Sheet and on to a second device, restores from a backup and an earlier copy, and works offline. They run on GitHub after every push.

To run them on your own computer (needs Node):

```
cd tests
git clone https://github.com/raiwet/raiwet.github.io .site
npm ci
npx playwright install chromium
npx playwright test
```
