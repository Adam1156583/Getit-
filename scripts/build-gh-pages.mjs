import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..');

const outDir = path.resolve(repoRoot, process.env.PAGES_OUT_DIR || '_site');
const landingDist = path.join(repoRoot, 'apps/landing/dist');
const partnerDist = path.join(repoRoot, 'apps/partner-web/dist');
const mobileDist = path.join(repoRoot, 'apps/mobile/dist');

function normalizeBasePath(raw) {
  let b = (raw || '/Getit-/').trim();
  if (!b.startsWith('/')) b = '/' + b;
  if (!b.endsWith('/')) b = b + '/';
  return b;
}

const basePath = normalizeBasePath(process.env.PAGES_BASE_PATH);
const appBase = `${basePath}app/`;
const partnerBase = `${basePath}partner/`;

for (const dir of [landingDist, partnerDist, mobileDist]) {
  if (!fs.existsSync(dir)) {
    throw new Error(`Missing build output directory: ${dir}`);
  }
}

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

fs.cpSync(landingDist, outDir, { recursive: true });
fs.cpSync(partnerDist, path.join(outDir, 'partner'), { recursive: true });
fs.cpSync(mobileDist, path.join(outDir, 'app'), { recursive: true });

fs.writeFileSync(path.join(outDir, '.nojekyll'), '', 'utf8');

const restoreSnippet = (expectedPrefix) =>
  `<script>(function(){try{if(window.location.search||window.location.hash)return;var p=sessionStorage.getItem('__getit_spa_redirect__');if(p){sessionStorage.removeItem('__getit_spa_redirect__');if(p.indexOf(${JSON.stringify(expectedPrefix)})===0){window.history.replaceState(null,'',p);}}}catch(e){}})();</script>`;

function injectSpaRestore(indexFile, expectedPrefix) {
  if (!fs.existsSync(indexFile)) return;
  const html = fs.readFileSync(indexFile, 'utf8');
  if (html.includes('__getit_spa_redirect__')) return;
  const patched = html.replace('<head>', `<head>\n    ${restoreSnippet(expectedPrefix)}`);
  fs.writeFileSync(indexFile, patched, 'utf8');
}

injectSpaRestore(path.join(outDir, 'index.html'), basePath);
injectSpaRestore(path.join(outDir, 'partner', 'index.html'), partnerBase);
injectSpaRestore(path.join(outDir, 'app', 'index.html'), appBase);

const fallbackHtml = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>getit! Redirecting...</title>
    <script>
      (function () {
        var path = window.location.pathname || '/';
        var rootBase = ${JSON.stringify(basePath)};
        var appBase = ${JSON.stringify(appBase)};
        var partnerBase = ${JSON.stringify(partnerBase)};
        var rootPrefix = rootBase.length > 1 ? rootBase.slice(0, -1) : rootBase;
        var appPrefix = appBase.slice(0, -1);
        var partnerPrefix = partnerBase.slice(0, -1);
        var target = rootBase;
        var normalizedPath = path === rootPrefix ? rootBase : path;
        if (path === appPrefix || path.indexOf(appBase) === 0) {
          target = appBase;
          normalizedPath = path === appPrefix ? appBase : path;
        } else if (path === partnerPrefix || path.indexOf(partnerBase) === 0) {
          target = partnerBase;
          normalizedPath = path === partnerPrefix ? partnerBase : path;
        }
        var suffix = (window.location.search || '') + (window.location.hash || '');
        if (normalizedPath === target) {
          window.location.replace(target + suffix);
          return;
        }
        var saved = false;
        try {
          sessionStorage.setItem('__getit_spa_redirect__', normalizedPath + suffix);
          saved = true;
        } catch (e) {}
        if (path !== target) {
          window.location.replace(saved ? target : target + suffix);
        }
      })();
    </script>
  </head>
  <body></body>
</html>
`;

fs.writeFileSync(path.join(outDir, '404.html'), fallbackHtml, 'utf8');
console.log(`Assembled GitHub Pages site at ${outDir} (base=${basePath})`);
