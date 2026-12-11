"""Construit index.html, autonome : les images (planche et burgers détourés) sont intégrées au fichier.

Usage : python3 build.py   (depuis ce dossier)
Images attendues dans images/ : planche.webp, groblochon.webp, smash.webp, ambert.webp, berny.webp
Planche : texture « Wood Table » de Dimitrios Savva, Poly Haven, licence CC0.
"""
import base64
from pathlib import Path

HERE = Path(__file__).resolve().parent
html = (HERE / 'source.html').read_text(encoding='utf-8')
for name in ['planche', 'groblochon', 'smash', 'ambert', 'berny']:
    data = base64.b64encode((HERE / 'images' / f'{name}.webp').read_bytes()).decode('ascii')
    marker = '{{' + name + '}}'
    assert marker in html, marker
    html = html.replace(marker, f'data:image/webp;base64,{data}')
(HERE / 'index.html').write_text(html, encoding='utf-8')
print(f"index.html : {len(html) // 1024} Ko")
