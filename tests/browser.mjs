// Clicks through the app in Chrome: first the preview, then the built live site in dist/
// against canned Supabase answers. The canned part checks our requests, not Supabase itself.
// Set CHROME if Chrome is somewhere unusual.
import assert from 'node:assert/strict';
import { test, before, after } from 'node:test';
import puppeteer from 'puppeteer-core';
import { serve } from './serve.mjs';

let browser, preview, live;
const at = server => `http://localhost:${server.address().port}/`;

before(async () => {
  preview = await serve('.', 0);
  live = await serve('dist', 0);
  browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] });
});
after(async () => {
  await browser?.close();
  preview?.close();
  live?.close();
});

// A page with its own storage. Any script error in it fails the test that uses it.
async function open({ width = 1200, height = 850 } = {}) {
  const page = await (await browser.createBrowserContext()).newPage();
  await page.setViewport({ width, height });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const until = (check, ...args) => page.waitForFunction(check, { timeout: 5000 }, ...args);
  return {
    page, errors, until,
    count: sel => page.$$eval(sel, els => els.length),
    text: sel => page.$eval(sel, el => el.textContent),
    sees: words => until(w => document.querySelector('main').textContent.includes(w), words),
    toast: words => until(w => { const t = document.getElementById('toast'); return !t.hidden && t.textContent.includes(w); }, words),
    error: words => until(w => [...document.querySelectorAll('.error')].some(e => !e.hidden && e.textContent.includes(w)), words),
    async click(label, inside = 'main, nav') {
      await until((l, i) => [...document.querySelectorAll(i)].some(r => [...r.querySelectorAll('button, a')].some(e => e.textContent === l)), label, inside);
      await page.evaluate((l, i) => [...document.querySelectorAll(i)].flatMap(r => [...r.querySelectorAll('button, a')]).find(e => e.textContent === l).click(), label, inside);
    },
    async fill(sel, value) {
      await page.waitForSelector(sel);
      await page.$eval(sel, el => { el.value = ''; });
      await page.type(sel, value);
    },
  };
}

async function openPreview(size) {
  const t = await open(size);
  await t.page.goto(at(preview));
  await t.page.waitForSelector('.flyer');
  return t;
}

test('search by words and area', async () => {
  const t = await openPreview();
  assert.equal(await t.count('.flyer'), 12);
  await t.page.select('#where', 'Northeast');
  assert.equal(await t.count('.flyer'), 4);
  await t.fill('#q', 'spanish');
  assert.equal(await t.count('.flyer'), 1);
  await t.page.select('#where', '');
  await t.fill('#q', 'zzz');
  assert.equal(await t.count('.empty'), 1);
  await t.click('Clear search');
  assert.equal(await t.count('.flyer'), 12);
  assert.deepEqual(t.errors, []);
});

test('an invited person joins, lists a skill, and an admin removes them', async () => {
  const t = await openPreview();
  await t.click('People');
  await t.fill('#invite-email', 'Zed@Example.com');
  await t.click('Add to the invite list');
  await t.sees('zed@example.com');

  await t.click('Log out');
  await t.fill('#email', 'nobody@example.com');
  await t.click('Send me a code');
  await t.fill('#code', '123456');
  await t.click('Log in');
  await t.error('wrong or has expired');

  await t.click('Use a different email');
  await t.fill('#email', 'zed@example.com');
  await t.click('Send me a code');
  await t.fill('#code', '123 456');
  await t.click('Log in');
  await t.page.waitForSelector('#name');
  assert.equal(await t.count('nav a'), 0, 'the profile comes first');

  await t.fill('#name', 'Zed <b>Z</b>');
  await t.page.select('#area', 'South');
  await t.fill('#link', 'javascript:alert(1)');
  await t.click('Save profile');
  await t.error('doesn’t look like a Signal link');
  await t.page.select('#app', 'whatsapp');
  await t.fill('#link', 'https://wa.me/15035550111');
  assert.equal(await t.page.$eval('.warn', e => e.hidden), false, 'warns that the link shows a phone number');
  await t.click('Save profile');

  await t.fill('#title', 'Juggling');
  await t.click('List this skill');
  await t.sees('Juggling');
  assert.doesNotMatch(await t.text('nav'), /People/);
  await t.page.evaluate(() => { location.hash = 'people'; });
  await t.sees('Zed <b>Z</b>');
  assert.equal(await t.count('#invite-email'), 0, 'members cannot open People');

  await t.page.select('#view-as', 'organizer@example.com');
  await t.click('People');
  await t.sees('Zed <b>Z</b>');
  await t.page.evaluate(() => {
    const b = [...document.querySelectorAll('.rows li')].find(e => e.textContent.includes('zed@')).querySelector('button');
    b.click(); b.click();
  });
  await t.toast('no longer has access');
  await t.click('Find');
  await t.page.waitForSelector('.flyer');
  assert.doesNotMatch(await t.text('main'), /Juggling/);
  assert.deepEqual(t.errors, []);
});

test('a name opens everything that person teaches', async () => {
  const t = await openPreview();
  await t.fill('#q', 'sourdough');
  await t.click('Maya Okafor');
  await t.sees('Knife sharpening');
  assert.equal(await t.text('h1'), 'Maya Okafor');
  assert.equal(await t.count('.flyer'), 2, 'the search does not narrow this page');
  assert.equal(await t.count('a[href="https://signal.me/#eu/sample-maya"]'), 1);
  await t.page.reload();
  await t.sees('Knife sharpening');
  await t.page.goBack();
  await t.page.waitForSelector('#q');
  assert.equal(await t.count('.flyer'), 1, 'the search is still there');

  await t.page.evaluate(() => { location.hash = 'person/nobody'; });
  await t.sees('No skills to show');
  assert.deepEqual(t.errors, []);
});

test('going back from a person keeps your place in the list', async () => {
  const t = await openPreview({ width: 360, height: 760 });
  await t.page.evaluate(() => scrollTo(0, 1500));
  await t.click('Theo Lindqvist');
  await t.page.waitForSelector('.who');
  assert.equal(await t.page.evaluate(() => scrollY), 0);
  await t.click('Back to all skills');
  await t.page.waitForSelector('#q');
  await t.until(() => Math.abs(scrollY - 1500) < 5);
});

test('nothing runs off the side of a small phone', async () => {
  const t = await openPreview({ width: 360, height: 760 });
  for (const [view, sel] of [['find', '#q'], ['teach', '#title'], ['profile', '#name'], ['people', '#invite-email'], ['person/maya%40example.com', '.who']]) {
    await t.page.evaluate(v => { location.hash = v; }, view);
    await t.page.waitForSelector(sel);
    assert.ok(await t.page.evaluate(() => document.documentElement.scrollWidth <= 360), view);
  }
  assert.deepEqual(t.errors, []);
});

/* The built live site */

const part = x => Buffer.from(JSON.stringify(x)).toString('base64url');
const TOKEN = [part({ alg: 'HS256', typ: 'JWT' }), part({ sub: 'u1', exp: 4e9 }), 'c2ln'].join('.');
const ANN = { id: 'u1', name: 'Ann', area: 'North', neighborhood: '', chat_app: 'signal', chat_link: 'https://signal.me/#eu/abc' };

async function openLive(hash = '', answers = {}) {
  const t = await open();
  await t.page.setRequestInterception(true);
  t.page.on('request', req => {
    const url = new URL(req.url());
    if (!url.hostname.endsWith('.supabase.co')) return url.hostname === 'localhost' ? req.continue() : req.abort();
    const send = (body, status = 200) => req.respond({ status, contentType: 'application/json', body: JSON.stringify(body),
      headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    if (req.method() === 'OPTIONS') return send({});
    switch (url.pathname) {
      case '/auth/v1/otp': return answers.otp ? send(answers.otp, answers.otp.code) : send({});
      case '/auth/v1/verify': return send({ access_token: TOKEN, refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: 4e9, user: { id: 'u1', email: 'ann@example.com' } });
      case '/auth/v1/user': return send({ id: 'u1', email: 'ann@example.com' });
      case '/rest/v1/rpc/my_access': return send(answers.access ?? 'member');
      case '/rest/v1/members': return send([ANN]);
      case '/rest/v1/skills': return send([{ id: 's', title: 'Bread', details: '', created_at: '2026-01-01', member: ANN }]);
      default: return send({}, 404);
    }
  });
  await t.page.goto(at(live) + hash);
  return t;
}

test('live: log in with a code', async () => {
  const answers = { otp: { code: 429, msg: 'slow down' } };
  const t = await openLive('', answers);
  await t.fill('#email', 'ann@example.com');
  assert.equal(await t.page.$eval('#demo', e => e.hidden), true, 'no preview bar');
  await t.click('Send me a code');
  await t.error('Wait a minute');
  answers.otp = null;
  await t.click('Send me a code');
  await t.fill('#code', '111111');
  await t.click('Log in');
  await t.sees('Bread');
  await t.click('Ann');
  await t.page.waitForSelector('.who');
  assert.equal(await t.text('h1'), 'Ann');
  assert.deepEqual(t.errors, []);
});

test('live: an uninvited address sees the same screen as an invited one', async () => {
  const t = await openLive('', { otp: { code: 403, msg: 'not_invited' } });
  await t.fill('#email', 'nobody@example.com');
  await t.click('Send me a code');
  await t.page.waitForSelector('#code');
  assert.equal(await t.count('.error:not([hidden])'), 0);
});

test('live: log in from an emailed link', async () => {
  const t = await openLive(`#access_token=${TOKEN}&expires_at=4000000000&expires_in=3600&refresh_token=r&token_type=bearer&type=magiclink`);
  await t.sees('Bread');
  assert.doesNotMatch(await t.page.evaluate(() => location.hash), /access_token/);
});

test('live: an expired link says so', async () => {
  const t = await openLive('#error=access_denied&error_code=otp_expired');
  await t.toast('expired');
});

test('live: an account without an invitation gets no further', async () => {
  const t = await openLive(`#access_token=${TOKEN}&expires_at=4000000000&expires_in=3600&refresh_token=r&token_type=bearer&type=magiclink`, { access: 'none' });
  await t.sees('not on the invite list');
  assert.equal(await t.count('.flyer'), 0);
});
