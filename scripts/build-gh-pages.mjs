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

const fallbackHtml = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>getit! Redirecting...</title>
    <script>
      (function () {
        var path = window.location.pathname || '/';
        var base = '/Getit-/';
        if (path.indexOf('/Getit-/app') === 0) {
          base = '/Getit-/app/';
        } else if (path.indexOf('/Getit-/partner') === 0) {
          base = '/Getit-/partner/';
        }
        window.location.replace(base + window.location.search + window.location.hash);
      })();
    </script>
  </head>
  <body></body>
</html>
`;

fs.writeFileSync(path.join(outDir, '404.html'), fallbackHtml, 'utf8');
console.log(`Assembled GitHub Pages site at ${outDir}`);
