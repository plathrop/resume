/**
 * Tests for the Chrome preflight that guards the PDF steps.
 *
 * The bug this covers: `npm run build` used to catch every PDF error and print
 * "Warning: PDF generation failed (Chrome may not be available)" before exiting
 * 0. A missing browser and a genuinely broken theme were indistinguishable, and
 * the summary still claimed PDFs were produced.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  decideChromePreflight,
  chromeUnavailableMessage,
  probeChromeExecutable,
} from './chrome.mjs';

const CHROME =
  '/home/grey/.cache/puppeteer/chrome/linux-148.0.7778.97/chrome-linux64/chrome';

const present = () => true;
const absent = () => false;

test('a present binary lets the PDF steps run', () => {
  const result = decideChromePreflight({
    isCI: false,
    probe: { path: CHROME, error: null },
    pathExists: present,
  });
  assert.equal(result.status, 'ok');
  assert.equal(result.chromePath, CHROME);
  assert.equal(result.message, null);
});

test('CI fails hard when the binary is missing', () => {
  const result = decideChromePreflight({
    isCI: true,
    probe: { path: CHROME, error: null },
    pathExists: absent,
  });
  assert.equal(result.status, 'fatal');
});

test('a local build skips instead of failing', () => {
  const result = decideChromePreflight({
    isCI: false,
    probe: { path: CHROME, error: null },
    pathExists: absent,
  });
  assert.equal(result.status, 'skip');
  assert.match(result.message, /No Chrome binary found/);
});

test('CI fails hard even when puppeteer cannot be resolved at all', () => {
  const result = decideChromePreflight({
    isCI: true,
    probe: { path: null, error: "Cannot find module 'puppeteer'" },
    pathExists: present,
  });
  assert.equal(result.status, 'fatal');
  assert.match(result.message, /Cannot find module 'puppeteer'/);
});

test('a null path is never treated as available', () => {
  const result = decideChromePreflight({
    isCI: false,
    probe: { path: null, error: null },
    pathExists: present,
  });
  assert.equal(result.status, 'skip');
});

test('the message names the expected path and the install command', () => {
  const message = chromeUnavailableMessage({
    chromePath: CHROME,
    probeError: null,
  });
  assert.match(message, new RegExp(CHROME.replace(/\//g, '\\/')));
  assert.match(message, /npx puppeteer browsers install chrome/);
});

test('the message spells out the partial-extraction repair', () => {
  // The installer exits 0 after unpacking only a few entries and then refuses
  // to repair the directory it left behind, so the notice must say to delete it.
  const message = chromeUnavailableMessage({
    chromePath: CHROME,
    probeError: null,
  });
  assert.match(message, /rm -rf "\$cache\/linux-148\.0\.7778\.97"/);
  assert.match(
    message,
    /unzip -qo "\$cache\/148\.0\.7778\.97-chrome-linux64\.zip"/,
  );
});

test('an unknown cache layout gets no repair commands', () => {
  const message = chromeUnavailableMessage({
    chromePath: '/opt/somewhere/else/chrome',
    probeError: null,
  });
  assert.match(message, /npx puppeteer browsers install chrome/);
  assert.doesNotMatch(message, /unzip/);
});

test('probeChromeExecutable reports rather than throws', () => {
  const probe = probeChromeExecutable();
  assert.ok('path' in probe && 'error' in probe);
  // Exactly one of the two is populated.
  assert.equal(Boolean(probe.path) !== Boolean(probe.error), true);
  if (probe.path) assert.match(probe.path, /chrome/);
});
