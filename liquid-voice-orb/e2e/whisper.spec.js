import { expect, test } from '@playwright/test';
import { installFakes } from './fakes.js';

// The browser's speech service is blocked (as in Brave) or missing (as in Firefox).
let chats, phrases, canTranscribe, failFirst;

test.beforeEach(async ({ page }) => {
  chats = [];
  phrases = [];
  canTranscribe = true;
  failFirst = false;
  await page.addInitScript(installFakes);
  await page.addInitScript(() => {
    window.SpeechRecognition.prototype.start = function () {
      window.__srStarts = (window.__srStarts || 0) + 1;
      setTimeout(() => this.onerror?.({ error: 'network' }), 50);
    };
    // A mic we can "talk" into: a tone that is silent until __talk(ms).
    navigator.mediaDevices.getUserMedia = async () => {
      const ctx = new AudioContext();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      gain.gain.value = 0;
      const out = ctx.createMediaStreamDestination();
      osc.connect(gain).connect(out);
      osc.start();
      window.__talk = (ms) => {
        gain.gain.value = 0.3;
        return new Promise((r) => setTimeout(() => ((gain.gain.value = 0), r()), ms));
      };
      return out.stream;
    };
  });
  await page.route('**/api/**', (r) => {
    const req = r.request();
    const path = new URL(req.url()).pathname;
    if (path === '/api/transcribe') {
      if (req.method() === 'GET') return r.fulfill({ json: { available: false, fallback: canTranscribe } });
      if (failFirst) {
        failFirst = false;
        return r.fulfill({ status: 502, json: { detail: 'busy' } });
      }
      phrases.push(req.postDataJSON());
      return r.fulfill({ json: { text: ['I am stressed about my internship because', 'my manager is difficult'][phrases.length - 1] ?? '' } });
    }
    if (path === '/api/chat') {
      chats.push(req.postDataJSON());
      return r.fulfill({ json: { reply: 'Ugh, that sounds hard.', crisis: false } });
    }
    if (path === '/api/turn') return r.fulfill({ json: { complete: true } });
    if (path === '/api/reminders') return r.fulfill({ json: { reminders: [] } });
    return r.fulfill({ json: {} });
  });
});

const listening = (page) => expect(page.getByText('Listening', { exact: true })).toBeVisible();

test('blocked speech service: the server transcribes phrases, which make one turn', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Start Now' }).click();
  await listening(page);
  await page.waitForTimeout(800);
  await page.evaluate(() => window.__talk(900));
  await expect.poll(() => phrases.length).toBe(1);
  await page.waitForTimeout(300);
  await page.evaluate(() => window.__talk(2500)); // longer than the pause that ends a turn
  await expect(page.locator('.ai-line')).toHaveText('Ugh, that sounds hard.');
  expect(chats.at(-1).history.at(-1).text).toBe('I am stressed about my internship because my manager is difficult');
  expect(chats).toHaveLength(1);
  expect(phrases).toHaveLength(2); // no second transcription of the whole turn
  expect(phrases[0].mime).toBe('audio/wav');
  expect(phrases[0].only_source).toBe(true);
  expect(Buffer.from(phrases[0].audio, 'base64').subarray(0, 4).toString()).toBe('RIFF');
  await listening(page);
  expect(await page.evaluate(() => window.__srStarts)).toBe(1); // the blocked service isn't tried again
});

test('blocked speech service and no key on the server: says what to do', async ({ page }) => {
  canTranscribe = false;
  await page.goto('/');
  await page.getByRole('button', { name: 'Start Now' }).click();
  await expect(page.getByText(/Open this page in Google Chrome/)).toBeVisible();
});

test('no speech recognition in the browser at all: still works', async ({ page }) => {
  await page.addInitScript(() => {
    window.SpeechRecognition = window.webkitSpeechRecognition = undefined;
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Start Now' }).click();
  await listening(page);
  await page.waitForTimeout(800);
  await page.evaluate(() => window.__talk(900));
  await expect(page.locator('.ai-line')).toHaveText('Ugh, that sounds hard.');
});

test('speech service that keeps stopping without an error, and one failed request: still works', async ({ page }) => {
  failFirst = true;
  await page.addInitScript(() => {
    window.SpeechRecognition.prototype.start = function () {
      setTimeout(() => this.onend?.(), 20);
    };
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Start Now' }).click();
  await listening(page);
  await page.waitForTimeout(3000);
  await page.evaluate(() => window.__talk(900));
  await expect(page.locator('.ai-line')).toHaveText('Ugh, that sounds hard.');
});

test('speech service that never starts and gives no error: still works', async ({ page }) => {
  await page.addInitScript(() => {
    window.SpeechRecognition.prototype.start = function () {};
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Start Now' }).click();
  await listening(page);
  await page.waitForTimeout(5000);
  await page.evaluate(() => window.__talk(900));
  await expect(page.locator('.ai-line')).toHaveText('Ugh, that sounds hard.');
});

test('speech service that hears speech but returns no words: still works', async ({ page }) => {
  await page.addInitScript(() => {
    window.SpeechRecognition.prototype.start = function () {
      setTimeout(() => (this.onstart?.(), this.onspeechstart?.()), 50);
    };
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Start Now' }).click();
  await listening(page);
  await page.waitForTimeout(9000);
  await page.evaluate(() => window.__talk(900));
  await expect(page.locator('.ai-line')).toHaveText('Ugh, that sounds hard.');
});
