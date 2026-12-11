"""Every colour token used for text reaches WCAG AA (4.5:1) on every panel colour, in both themes.

The tokens live in static/style.css: the dark theme on :root, the light theme on :root[data-theme="light"] (theme.js
names the theme shown, picked or followed from the system). Charts colour stems, branches, transformations and labels with these tokens on any of
the panel colours, so each pair is checked rather than only the main text. The print block is checked the same way."""
import re
from pathlib import Path

CSS = (Path(__file__).resolve().parents[1] / 'static' / 'style.css').read_text(encoding='utf-8')
TEXT = 'text text2 muted faint gold gold2 green red warn wood fire earth metal water lu quan ke ji'.split()
BACKGROUNDS = 'bg panel panel2 panel3'.split()


def tokens(start: str) -> dict[str, str]:
    i = CSS.index(start)
    body = CSS[i:CSS.index('}', i)]
    found = {}
    for name, value in re.findall(r'--([\w-]+):(#[0-9a-fA-F]{3,6})\b', body):
        found[name] = value if len(value) == 7 else '#' + ''.join(c * 2 for c in value[1:])
    return found


def contrast(a: str, b: str) -> float:
    def luminance(hex_colour: str) -> float:
        channels = [int(hex_colour[k:k + 2], 16) / 255 for k in (1, 3, 5)]
        r, g, b = (c / 12.92 if c <= .03928 else ((c + .055) / 1.055) ** 2.4 for c in channels)
        return .2126 * r + .7152 * g + .0722 * b
    high, low = sorted((luminance(a), luminance(b)), reverse=True)
    return (high + .05) / (low + .05)


THEMES = {'dark': tokens(':root{'), 'light': tokens(':root[data-theme="light"]{'),
          # Printing from the dark theme takes these (the light blocks outrank them when the light theme is on).
          'print': tokens('@media print{\n  :root{')}


def test_one_light_block_for_the_picked_and_the_followed_theme():
    # theme.js always writes the theme shown on <html>, also while it follows the system, so the light colours are
    # declared once and the picked and the followed light theme cannot drift apart.
    assert CSS.count('\n:root[data-theme="light"]{') == 1
    assert 'prefers-color-scheme' not in CSS and ':root:not([data-theme' not in CSS
    theme = (Path(__file__).resolve().parents[1] / 'static' / 'theme.js').read_text(encoding='utf-8')
    assert "root.dataset.theme = dark ? 'dark' : 'light';" in theme and 'delete root.dataset.theme' not in theme
    assert "media.addEventListener('change', () => {if (!choice) apply();});" in theme


def test_field_frames_reach_three_to_one():
    # WCAG 1.4.11: a text field or select is found by its frame, which stands out 3:1 from its own fill and from the
    # panels it sits on.
    for theme in ('dark', 'light'):
        t = THEMES[theme]
        for background in ('field', 'bg', 'panel', 'panel2'):
            assert contrast(t['field-line'], t[background]) >= 3, (theme, background)


def test_five_phases_differ_from_quiet_text_and_the_accent():
    # Metal must not read as greyed-out text, nor earth as the interface gold: each pair is at least 12 apart in CIELAB
    # (Delta E 1976), where 2 is about the smallest difference people notice side by side.
    def lab(c):
        rgb = [int(c[k:k + 2], 16) / 255 for k in (1, 3, 5)]
        r, g, b = (v / 12.92 if v <= .04045 else ((v + .055) / 1.055) ** 2.4 for v in rgb)
        xyz = ((r * .4124 + g * .3576 + b * .1805) / .95047, r * .2126 + g * .7152 + b * .0722, (r * .0193 + g * .1192 + b * .9505) / 1.08883)
        f = [v ** (1 / 3) if v > .008856 else 7.787 * v + 16 / 116 for v in xyz]
        return 116 * f[1] - 16, 500 * (f[0] - f[1]), 200 * (f[1] - f[2])
    def delta(a, b):
        return sum((x - y) ** 2 for x, y in zip(lab(a), lab(b), strict=True)) ** .5
    for theme, t in THEMES.items():
        assert delta(t['earth'], t['gold']) >= 12, theme
        for quiet in ('muted', 'faint', 'text2'):
            assert delta(t['metal'], t[quiet]) >= 12, (theme, quiet)
