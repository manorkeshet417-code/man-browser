// Download buttons: point straight at the newest installer on GitHub Releases.
const REPO = 'manorkeshet417-code/man-browser';
document.querySelectorAll('[data-download]').forEach(a => { a.href = `https://github.com/${REPO}/releases/latest`; }); // works even if the API doesn't answer
(async () => {
  try {
    const r = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`);
    if (!r.ok) return;
    const rel = await r.json();
    const setup = (rel.assets || []).find(x => /^ManBrowser-Setup-.*\.exe$/i.test(x.name));
    if (setup) document.querySelectorAll('[data-download]').forEach(a => { a.href = setup.browser_download_url; });
    document.querySelectorAll('[data-version]').forEach(e => { e.textContent = String(rel.tag_name).replace(/^v/, ''); });
  } catch { /* keep the releases-page link */ }
})();
