import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isOn, webUrl } from '../src/lib/urls.ts';

const PAGE = 'https://urstrulypj.in/classic/';

test('webUrl: web addresses pass, and paths are filled in from the page', () => {
  assert.equal(webUrl('https://letterboxd.com/film/dune/', PAGE), 'https://letterboxd.com/film/dune/');
  assert.equal(webUrl('/_astro/a.webp', PAGE), 'https://urstrulypj.in/_astro/a.webp');
  assert.equal(webUrl('/_astro/a.webp', 'http://localhost:4321/'), 'http://localhost:4321/_astro/a.webp');
});

test('webUrl: anything else is dropped', () => {
  for (const url of ['javascript:alert(1)', ' JaVa\nScript:alert(1)', 'data:text/html,<b>hi', 'https://', '', null, undefined]) {
    assert.equal(webUrl(url, PAGE), '');
  }
});

test('isOn: the domain and its subdomains', () => {
  assert.ok(isOn('https://is1-ssl.mzstatic.com/image/thumb/a/100x100bb.jpg', 'mzstatic.com'));
  assert.ok(isOn('https://cdn-images.dzcdn.net/images/artist/a/500x500-000000-80-0-0.jpg', 'dzcdn.net'));
  assert.ok(isOn('https://mzstatic.com/a.jpg', 'mzstatic.com'));
});

test('isOn: not a lookalike, or a mention elsewhere in the address', () => {
  for (const url of [
    'https://mzstatic.com.evil.test/a.jpg',
    'https://evilmzstatic.com/a.jpg',
    'https://evil.test/mzstatic.com/a.jpg',
    'https://evil.test/?from=is1.mzstatic.com',
    'https://mzstatic.com@evil.test/a.jpg',
    'not an address',
  ]) {
    assert.equal(isOn(url, 'mzstatic.com'), false, url);
  }
});
