/**
 * Photographs the first frame of the home page's film, wide and tall, and writes the stills to
 * src/assets/take/. The page shows one behind the words until the real thing is ready to roll.
 *
 *   npm run dev      (in another terminal)
 *   npm run stills   (or: npm run stills -- http://localhost:4321/)
 *
 * Run it again after changing how the opening looks. The stills are committed, so a normal build
 * never needs this script. It uses the Chrome on this computer; set CHROME_PATH if it isn't found.
 */
import sharp from 'sharp';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/* take.css lays these over the live picture. The wide one fills the height and the tall one the width, so each only
   has to be as long, the other way, as the most stretched window it is meant for. */
const SHOTS = [
  { name: 'opening-wide', width: 2592, height: 1080 },
  { name: 'opening-tall', width: 900, height: 2000 },
];
const OUT = fileURLToPath(new URL('../src/assets/take/', import.meta.url));
const TIMEOUT = 45_000;

const page = new URL(process.argv[2] ?? 'http://localhost:4321/');
page.searchParams.set('quality', '2');

const chromePath = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].find((path) => path && existsSync(path));
if (!chromePath) throw new Error('Chrome was not found. Set CHROME_PATH to its program file.');
await fetch(page).catch(() => {
  throw new Error(`Nothing answers at ${page.origin}. Start the site with "npm run dev" first.`);
});

const profile = await mkdtemp(join(tmpdir(), 'stills-'));
const chrome = spawn(chromePath, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--hide-scrollbars', 'about:blank'], {
  stdio: ['ignore', 'ignore', 'pipe'],
});
const closed = new Promise((resolve) => chrome.once('exit', resolve));

try {
  const endpoint = await new Promise<string>((resolve, reject) => {
    let log = '';
    const timer = setTimeout(() => reject(new Error('Chrome did not start.')), TIMEOUT);
    chrome.once('error', reject);
    chrome.stderr.on('data', (chunk) => {
      log += chunk;
      const found = /DevTools listening on (ws:\S+)/.exec(log);
      if (!found) return;
      clearTimeout(timer);
      resolve(found[1]);
    });
  });
  const tabs = (await (await fetch(`http://${new URL(endpoint).host}/json/list`)).json()) as { type: string; webSocketDebuggerUrl: string }[];
  const socket = new WebSocket(tabs.find((tab) => tab.type === 'page')!.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });

  let calls = 0;
  const send = <T>(method: string, params: object = {}) =>
    new Promise<T>((resolve, reject) => {
      const id = ++calls;
      const timer = setTimeout(() => reject(new Error(`${method} took too long.`)), TIMEOUT);
      const listen = (event: MessageEvent) => {
        const message = JSON.parse(String(event.data));
        if (message.id !== id) return;
        clearTimeout(timer);
        socket.removeEventListener('message', listen);
        if (message.error) reject(new Error(`${method}: ${message.error.message}`));
        else resolve(message.result);
      };
      socket.addEventListener('message', listen);
      socket.send(JSON.stringify({ id, method, params }));
    });
  const evaluate = async (expression: string) =>
    (await send<{ result: { value?: unknown } }>('Runtime.evaluate', { expression, returnByValue: true })).result.value;

  await mkdir(OUT, { recursive: true });
  for (const { name, width, height } of SHOTS) {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: page.href });
    const start = Date.now();
    while (!(await evaluate(`innerWidth === ${width} && document.documentElement.classList.contains('rolling')`))) {
      if (Date.now() - start > TIMEOUT) throw new Error('The film never started: this Chrome may have no WebGL.');
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    // the picture alone, without the words, the grain or the still that is already there
    await evaluate(`document.head.insertAdjacentHTML('beforeend', '<style>body * { visibility: hidden !important; transition: none !important } body .lens { visibility: visible !important; opacity: 1 !important }</style>')`);
    await new Promise((resolve) => setTimeout(resolve, 300));
    const { data } = await send<{ data: string }>('Page.captureScreenshot', { format: 'png' });
    const { size } = await sharp(Buffer.from(data, 'base64')).webp({ quality: 72, effort: 6 }).toFile(join(OUT, `${name}.webp`));
    console.log(`${name}.webp  ${width}×${height}  ${Math.round(size / 1024)} kB`);
  }
  socket.close();
} finally {
  chrome.kill();
  await closed;
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
