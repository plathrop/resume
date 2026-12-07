/**
 * Chrome/Puppeteer preflight for the PDF steps.
 *
 * resume-cli renders PDFs by driving Puppeteer, which needs a Chrome binary
 * downloaded into the Puppeteer cache. Everything else the build produces
 * (HTML, JSON, YAML, assets) needs no browser. So Chrome is a precondition for
 * a *subset* of the output, and the build has to decide what to do about an
 * absent browser before it starts work:
 *
 *   - CI: fatal. The workflow installs Chrome explicitly, so its absence means
 *     that step broke. Deploying a site whose PDFs silently went missing is a
 *     regression of the public artifact, not a warning.
 *   - Local: skip the PDF steps and say so clearly, once, with the fix. A
 *     browserless machine can still render and review prose.
 *
 * The decision is pure so it can be tested without touching a real browser
 * cache. `probeChromeExecutable` is the impure half that does the lookup.
 */

import { createRequire } from 'module';
import { existsSync } from 'fs';

/**
 * Locate the Chrome binary that resume-cli's Puppeteer will actually launch.
 *
 * Resolved through the same puppeteer package resume-cli itself requires, so a
 * non-deduped install can't make this check inspect a different path than the
 * PDF step uses. Honours PUPPETEER_EXECUTABLE_PATH / PUPPETEER_CACHE_DIR,
 * because `executablePath()` does.
 *
 * Returns `{ path, error }` and never throws: an unresolvable puppeteer is a
 * finding to report, not a crash.
 */
export function probeChromeExecutable() {
  try {
    const require = createRequire(import.meta.url);
    const fromResumeCli = createRequire(
      require.resolve('resume-cli/package.json'),
    );
    const puppeteer = fromResumeCli('puppeteer');
    return { path: puppeteer.executablePath(), error: null };
  } catch (error) {
    return { path: null, error: error.message };
  }
}

/**
 * Decide what to do about the PDF steps.
 *
 * @param {object}   opts
 * @param {boolean}  opts.isCI        CI builds must not succeed without PDFs.
 * @param {object}   opts.probe      Result of probeChromeExecutable().
 * @param {Function} [opts.pathExists] Injectable for tests.
 * @returns {{status: 'ok'|'skip'|'fatal', chromePath: string|null, message: string|null}}
 */
export function decideChromePreflight({ isCI, probe, pathExists = existsSync }) {
  const chromePath = probe?.path ?? null;
  if (chromePath && pathExists(chromePath)) {
    return { status: 'ok', chromePath, message: null };
  }
  return {
    status: isCI ? 'fatal' : 'skip',
    chromePath,
    message: chromeUnavailableMessage({
      chromePath,
      probeError: probe?.error ?? null,
    }),
  };
}

/**
 * Explain a missing browser, including how to recover from the failure mode
 * this repo actually hits: the installer downloads and unpacks a partial tree,
 * exits 0, and leaves a directory that blocks every later attempt.
 */
export function chromeUnavailableMessage({ chromePath, probeError }) {
  const lines = ['No Chrome binary found for Puppeteer; PDFs cannot be rendered.'];

  if (chromePath) {
    lines.push('', `  Expected: ${chromePath}`);
  }
  if (probeError) {
    lines.push(`  Lookup failed: ${probeError.split('\n')[0]}`);
  }

  lines.push(
    '',
    '  Install it:',
    '    npx puppeteer browsers install chrome',
  );

  const repair = manualRepairCommands(chromePath);
  if (repair) {
    lines.push(
      '',
      '  If that exits 0 but the binary is still missing, the extractor failed',
      '  silently and left a partial directory behind. The installer refuses to',
      '  repair an existing directory, so remove it first, then either retry or',
      '  unzip the cached archive by hand:',
      ...repair.map((line) => `    ${line}`),
    );
  }

  return lines.join('\n');
}

/**
 * Exact shell commands to repair the cache layout on Linux, derived from the
 * path Puppeteer reported (…/chrome/linux-<ver>/chrome-linux64/chrome). Returns
 * null for unknown layouts rather than guessing wrong paths at the user.
 */
function manualRepairCommands(chromePath) {
  const version = /[\\/]linux-([^\\/]+)[\\/]/.exec(chromePath ?? '')?.[1];
  if (!version) return null;
  const cache = '~/.cache/puppeteer/chrome';
  return [
    `cache=${cache}`,
    `rm -rf "$cache/linux-${version}"`,
    `mkdir -p "$cache/linux-${version}"`,
    `unzip -qo "$cache/${version}-chrome-linux64.zip" -d "$cache/linux-${version}"`,
  ];
}
