"""Slirbromsens knarr (2026-12-30): syntetiskt, ersätter det metalliska väsandet. Kör: python3 scripts/fishing-sfx/creak.py public/sounds/fishing
Korta, ojämna ryck (som trä eller läder som ger efter) får några låga resonanser att klinga. Allt läggs i en ring, så loopen är sömlös."""
import subprocess, sys
import numpy as np
SR, L, MARGIN = 44100, 2.13, 0.15  # loopen går mellan 0,15 och 2,28 s, se DRAG_LOOP i src/audio/samples.ts
rng = np.random.default_rng(7)
n = int(round(SR * L))
# Ryckens tider: i snitt cirka 24 per sekund, med en långsam våg i takten och lite slump, så att det inte blir en ton.
times, t = [], 0.0
while t < L - 0.02:
    times.append(t)
    t += (1 / (24 + 6 * np.sin(2 * np.pi * 2 * t / L))) * rng.uniform(0.75, 1.25)
out = np.zeros(n)
tt = np.arange(int(0.09 * SR)) / SR
for t in times:
    bend = 1 + 0.09 * np.sin(2 * np.pi * 3 * t / L) + rng.uniform(-0.03, 0.03)
    grain = sum(a * np.sin(2 * np.pi * f * bend * tt + rng.uniform(0, 6.28)) * np.exp(-tt / d)
                for f, a, d in [(330, 0.8, 0.020), (520, 1.0, 0.016), (810, 0.7, 0.011), (1240, 0.35, 0.007)])
    grain = grain * (1 - np.exp(-tt / 0.0012)) * rng.uniform(0.6, 1.0)
    np.add.at(out, (int(t * SR) + np.arange(len(tt))) % n, grain)
# Mjukt lågpass vid 2 kHz (i ringen, så skarven förblir exakt).
f = np.fft.rfftfreq(n, 1 / SR)
out = np.fft.irfft(np.fft.rfft(out) / np.sqrt(1 + (f / 2000) ** 8), n)
out *= 10 ** (-12 / 20) / np.abs(out).max()
m = int(MARGIN * SR)
pcm = (np.concatenate([out[-m:], out, out[:m]]) * 32767).astype(np.int16).tobytes()
subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "s16le", "-ar", str(SR), "-ac", "1", "-i", "-", "-codec:a", "libmp3lame", "-b:a", "64k", f"{sys.argv[1]}/drag-creak.mp3"], input=pcm, check=True)
