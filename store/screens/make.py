#!/usr/bin/env python3
"""Rebuild the Chrome Web Store screenshots and marquee from slides.html.

Uses the real popup (popup.html/css/js) with fake Chrome APIs (popup-stub.js),
renders each slide with headless Chrome, and writes:
  store/screenshot-1..5.png        (1280×800)
  store/promo-marquee-1400x560.png (1400×560)

Run: python3 store/screens/make.py   (needs Google Chrome installed)
"""
import pathlib
import shutil
import subprocess
import struct

ROOT = pathlib.Path(__file__).resolve().parents[2]
HERE = ROOT / 'store' / 'screens'
BUILD = HERE / 'build'
STORE = ROOT / 'store'
CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'


def build_popups():
    shutil.rmtree(BUILD, ignore_errors=True)
    (BUILD / 'icons').mkdir(parents=True)
    shutil.copy(ROOT / 'icons' / 'icon48.png', BUILD / 'icons' / 'icon48.png')
    shutil.copy(ROOT / 'popup.js', BUILD / 'popup.js')

    css = (ROOT / 'popup.css').read_text()
    dark = css.replace('@media (prefers-color-scheme: dark)', '@media all')
    assert dark != css, 'popup.css has no dark-mode block to force'
    (BUILD / 'popup-light.css').write_text(css)
    (BUILD / 'popup-dark.css').write_text(dark)

    html = (ROOT / 'popup.html').read_text()
    stub = (HERE / 'popup-stub.js').read_text()
    assert 'href="popup.css"' in html and '<script src="popup.js"></script>' in html
    for theme in ('light', 'dark'):
        page = html.replace('href="popup.css"', f'href="popup-{theme}.css"')
        page = page.replace('<script src="popup.js"></script>', f'<script>\n{stub}\n</script>\n<script src="popup.js"></script>')
        (BUILD / f'popup-{theme}.html').write_text(page)


def png_size(path):
    with open(path, 'rb') as f:
        return struct.unpack('>II', f.read(24)[16:24])


def render(query, out, w, h):
    subprocess.run(
        [
            CHROME, '--headless=new', '--disable-gpu', '--hide-scrollbars',
            '--force-device-scale-factor=1', f'--window-size={w},{h}',
            '--virtual-time-budget=4000', '--allow-file-access-from-files',
            f'--user-data-dir={BUILD / "profile"}',
            f'--screenshot={out}', f'file://{HERE / "slides.html"}?{query}',
        ],
        check=True, capture_output=True,
    )
    size = png_size(out)
    assert size == (w, h), f'{out.name}: got {size}, expected {(w, h)}'
    print(f'wrote {out.relative_to(ROOT)} {w}×{h}')


if __name__ == '__main__':
    build_popups()
    for n in range(1, 6):
        render(f'n={n}', STORE / f'screenshot-{n}.png', 1280, 800)
    render('n=marquee', STORE / 'promo-marquee-1400x560.png', 1400, 560)
    shutil.rmtree(BUILD / 'profile', ignore_errors=True)
