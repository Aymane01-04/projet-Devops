from datetime import date, timedelta
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

OUT = Path(__file__).resolve().parent
W, H = 1900, 1000
im = Image.new('RGB', (W, H), '#f5f7fa')
d = ImageDraw.Draw(im)
fonts = Path('C:/Windows/Fonts')


def font(size, bold=False):
    return ImageFont.truetype(str(fonts / ('segoeuib.ttf' if bold else 'segoeui.ttf')), size)


def label(x, y, value, size=20, color='#26394a', bold=False, anchor=None):
    d.text((x, y), value, font=font(size, bold), fill=color, anchor=anchor)


def day(month, number):
    return date(2026, month, number)


start, end = day(10, 29), day(12, 31)
left, right, top, bottom = 430, 1840, 215, 872
total = (end - start).days + 1


def x(value):
    return left + (value - start).days * (right - left) / total


periods = [
    ('Sprint 1', day(10, 29), day(11, 13), '#e8eef5', '#526d89'),
    ('Sprint 2', day(11, 14), day(11, 29), '#e5f2ed', '#238460'),
    ('Sprint 3', day(11, 30), day(12, 15), '#e8eefb', '#456bb0'),
    ('Sprint 4', day(12, 16), day(12, 31), '#f7eddf', '#a96b24'),
]

d.rectangle((0, 0, W, 142), fill='#142536')
label(52, 32, 'MarketSense AI', 34, '#ffffff', True)
label(52, 80, 'Diagramme de Gantt · Planning du projet', 25, '#b7d2e1')
label(1840, 64, '29 OCT. — 31 DÉC.', 22, '#77d7ac', True, 'rm')
label(52, 163, 'ACTIVITÉS', 16, '#60788c', True)
for name, a, b, bg, fg in periods:
    xa, xb = x(a), x(b + timedelta(days=1))
    d.rectangle((xa, 155, xb, bottom), fill=bg)
    d.line((xa, 155, xa, bottom), fill='#b6c5d2', width=2)
    mid = (xa + xb) / 2
    label(mid, 165, name, 21, fg, True, 'mt')
    label(mid, 192, f'{a:%d/%m} – {b:%d/%m} · {(b-a).days+1} j', 15, fg, False, 'mt')

rows = [
    ('Étude de l’existant', day(10, 29), day(11, 5), 0, None),
    ('Authentification et utilisateurs', day(11, 6), day(11, 13), 0, None),
    ('Collecte, analyse fondamentale et prédiction intelligente', day(11, 14), day(11, 29), 1, None),
    ('Calendrier économique', day(11, 30), day(12, 15), 2, None),
    ('Administration et supervision', day(12, 16), day(12, 23), 3, None),
    ('Tableau de bord', day(12, 24), day(12, 31), 3, None),
]
for i, (name, a, b, period, story_count) in enumerate(rows):
    y = top + 12 + i * 92
    d.line((40, y + 67, right, y + 67), fill='#cbd5df', width=1)
    if name == 'Collecte, analyse fondamentale et prédiction intelligente':
        label(410, y + 19, 'Collecte, analyse fondamentale', 20, '#26394a', True, 'rm')
        label(410, y + 43, 'et prédiction intelligente', 20, '#26394a', True, 'rm')
    else:
        label(410, y + 29, name, 21, '#26394a', True, 'rm')
    xa, xb = x(a) + 5, x(b + timedelta(days=1)) - 5
    color = periods[period][4]
    d.rounded_rectangle((xa, y + 9, xb, y + 53), radius=8, fill=color)

d.line((left, bottom, right, bottom), fill='#aebdcb', width=2)
for value in [day(10, 29), day(11, 14), day(11, 30), day(12, 16), day(12, 31)]:
    px = x(value) if value != end else right
    d.line((px, bottom, px, bottom + 8), fill='#8295a8', width=2)
    label(px, bottom + 14, value.strftime('%d/%m'), 15, '#52677b', False, 'mt' if value != end else 'rt')
label(52, 940, 'Durée totale · 64 jours calendaires', 18, '#26394a', True)
label(1840, 940, 'Sprints de 2 à 3 semaines · Planning prévisionnel', 18, '#60788c', False, 'ra')
im.save(OUT / 'gantt_marketsense_corrige.png', optimize=True)
