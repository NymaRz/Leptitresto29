# Planche ronde en bois huilé, dessinée de zéro (aucune photo) : lattes de ton proche, fil fin, rainure à jus, bord arrondi.
# Usage : python3 scripts/build-planche-bois.py 29 public/photos/planche-bois  (graine, puis chemin de sortie sans extension ; écrit planche-bois.webp, -800.webp et -flou.webp)
# Texture « couleur » seulement : la lumière est posée par-dessus dans la page (elle ne doit pas tourner avec le bois).
import sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

N = 1400
rng = np.random.default_rng(int(sys.argv[1]) if len(sys.argv) > 1 else 29)
out = sys.argv[2] if len(sys.argv) > 2 else 'planche'

def smooth_noise(gw, gh, w=N, h=N):
    a = rng.random((gh, gw)).astype(np.float32)
    im = Image.fromarray((a * 255).astype(np.uint8)).resize((w, h), Image.BICUBIC)
    return np.asarray(im, np.float32) / 255.0

def fbm(base, octaves=4):
    v = np.zeros((N, N), np.float32); amp = 1.0; tot = 0
    for o in range(octaves):
        g = base * 2 ** o
        v += amp * smooth_noise(g, g); tot += amp; amp *= 0.5
    return v / tot

y, x = np.mgrid[0:N, 0:N].astype(np.float32)
# Fil du bois le long de y : ondulations lentes + fibres étirées.
warp = (fbm(3, 3) - 0.5) * 60 + (fbm(8, 2) - 0.5) * 10
fibers = smooth_noise(N // 3, 14)            # fines fibres, très étirées en y
fibers2 = smooth_noise(N // 7, 6)
low = fbm(2, 3)

# Lattes collées : largeurs proches, tons très proches (pas de latte claire).
widths = []
while sum(widths) < N + 300:
    widths.append(int(rng.uniform(205, 265)))
off = -int(rng.uniform(40, 120))
edges = np.cumsum([off] + widths)
plank = np.zeros((N, N), np.int32)
for i in range(len(edges) - 1):
    plank[:, max(0, edges[i]):max(0, min(N, edges[i + 1]))] = i
nP = len(widths)
tone = rng.uniform(-0.045, 0.045, nP).astype(np.float32)
freq = rng.uniform(0.045, 0.07, nP).astype(np.float32)
phase = rng.uniform(0, 1, nP).astype(np.float32)
flip = rng.choice([-1, 1], nP).astype(np.float32)

xl = x - edges[plank].astype(np.float32)
pw = np.array(widths, np.float32)[plank]
# Deux débits de bois : fil droit (quartier) ou « cathédrales » (dosse), cernes d'écart irrégulier.
kind = rng.random(nP) < 0.6
cx0 = rng.uniform(0.2, 0.8, nP).astype(np.float32); cy0 = rng.uniform(0.05, 0.95, nP).astype(np.float32)
el = rng.uniform(0.07, 0.15, nP).astype(np.float32)
dx = xl - cx0[plank] * pw + warp * flip[plank]
dy = y - cy0[plank] * N
straight = dx
cathedral = np.sqrt(dx ** 2 + (el[plank] * dy) ** 2)
u = np.where(kind[plank], cathedral, np.abs(straight) + 0.0 * dy)
bend = (fbm(3, 3) - 0.5) * 3.6
P = u * freq[plank] * 0.5 + phase[plank] + bend
g = P % 1.0
# Cerne : passage progressif bois de printemps → bois d'été (pas un trait), fin liseré sombre, fils très fins.
soft = 0.5 - 0.5 * np.cos(2 * np.pi * g)
line = np.clip((g - 0.86) / 0.05, 0, 1) * np.clip((1.0 - g) / 0.09, 0, 1)
gf = (P * 5.3 + 0.6 * fibers2) % 1.0
fine = np.clip((gf - 0.8) / 0.08, 0, 1) * np.clip((1.0 - gf) / 0.12, 0, 1)
pores = smooth_noise(N // 2, N // 14)
pores = np.clip((pores - 0.74) / 0.12, 0, 1) * (1 - soft)
blot = fbm(5, 3)
band = smooth_noise(46, 3)
v = 0.6 - 0.12 * soft - 0.1 * line - 0.07 * fine - 0.1 * pores + 0.10 * (fibers - 0.5) + 0.06 * (fibers2 - 0.5) + 0.16 * (blot - 0.5) + 0.16 * (band - 0.5) + tone[plank]

# Couleurs : noyer / chêne fumé, chaud mais peu saturé : les burgers ressortent.
dark = np.array([38, 23, 14], np.float32)
mid = np.array([84, 55, 34], np.float32)
light = np.array([128, 90, 58], np.float32)
t = np.clip(v, 0, 1)[..., None]
col = np.where(t < 0.5, dark + (mid - dark) * (t / 0.5), mid + (light - mid) * ((t - 0.5) / 0.5))
# Chaque latte a sa nuance (un peu plus rouge ou plus grise), comme du vrai bois.
hue = rng.uniform(-1, 1, nP).astype(np.float32)[plank][..., None]
col = col * (1 + 0.05 * hue * np.array([1, -0.2, -0.8], np.float32))

# Joints entre lattes : un trait très fin, à peine plus sombre.
seam = np.zeros((N, N), np.float32)
for e in edges[1:-1]:
    if 0 < e < N:
        seam += np.exp(-((x - e) ** 2) / (2 * 0.9 ** 2))
col *= (1 - 0.22 * np.clip(seam, 0, 1))[..., None]

# Quelques traces de couteau, très légères.
marks = Image.new('L', (N, N), 0)
d = ImageDraw.Draw(marks)
for _ in range(70):
    cx, cy = rng.uniform(200, 1200, 2); a = rng.uniform(0, np.pi); l = rng.uniform(30, 160)
    d.line([(cx - l * np.cos(a), cy - l * np.sin(a)), (cx + l * np.cos(a), cy + l * np.sin(a))], fill=int(rng.uniform(40, 110)), width=1)
marks = np.asarray(marks.filter(ImageFilter.GaussianBlur(0.6)), np.float32) / 255
col = col * (1 - 0.0) + (np.array([200, 150, 100], np.float32) - col) * (0.06 * marks)[..., None]

# Rainure à jus et bord arrondi (profil symétrique : aucune lumière qui tournerait avec la planche).
c = (N - 1) / 2; R = N / 2 - 6
r = np.hypot(x - c, y - c)
rg, wg = 0.855 * R, 0.016 * R
groove = np.exp(-((r - rg) / wg) ** 2)
lip = np.exp(-((r - (rg - 2.2 * wg)) / (0.9 * wg)) ** 2) + np.exp(-((r - (rg + 2.2 * wg)) / (0.9 * wg)) ** 2)
col *= (1 - 0.5 * groove + 0.07 * lip)[..., None]
edge = np.clip((r - 0.955 * R) / (0.045 * R), 0, 1)
col *= (1 + 0.12 * np.sin(edge * np.pi) - 0.35 * edge ** 3)[..., None]
# Très légère usure au centre (zone de coupe) : un peu plus clair et mat.
col *= (1 + 0.05 * np.exp(-(r / (0.5 * R)) ** 2))[..., None]

alpha = np.clip(R - r + 0.5, 0, 1)
rgba = np.dstack([np.clip(col, 0, 255), alpha * 255]).astype(np.uint8)
im = Image.fromarray(rgba, 'RGBA')
im.save(f'{out}.webp', quality=86, method=6)
im.resize((800, 800), Image.LANCZOS).save(f'{out}-800.webp', quality=84, method=6)
# Version floue pour le fond de la planche (profondeur de champ) : petite, le flou n'a pas besoin de détails.
im.resize((600, 600), Image.LANCZOS).filter(ImageFilter.GaussianBlur(3)).save(f'{out}-flou.webp', quality=80, method=6)
print('ok', nP, 'lattes')
