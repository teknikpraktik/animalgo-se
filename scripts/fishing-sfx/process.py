"""Efterbehandlar fiskeljuden: mono 44,1 kHz, trimmar tystnad, korta toningar, toppnivå, och en sömlös loop för slirbromsen."""
import json, subprocess, sys, wave
import numpy as np
RAW, OUT = sys.argv[1], sys.argv[2]
SR = 44100
def load(p):
    pcm = subprocess.run(["ffmpeg", "-v", "error", "-i", p, "-ac", "1", "-ar", str(SR), "-f", "s16le", "-"], capture_output=True, check=True).stdout
    return np.frombuffer(pcm, np.int16).astype(np.float32) / 32768
def save(x, name):
    x = np.clip(x, -1, 1)
    wav = f"{OUT}/{name}.wav"
    with wave.open(wav, "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes((x * 32767).astype(np.int16).tobytes())
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", wav, "-codec:a", "libmp3lame", "-b:a", "64k", f"{OUT}/{name}.mp3"], check=True)
def trim(x, thr_db=-50, pre_ms=4):
    env = np.abs(x); thr = 10 ** (thr_db / 20) * env.max() / 10 ** (-0 / 20)
    idx = np.where(env > max(thr, 1e-4))[0]
    a = max(0, idx[0] - int(SR * pre_ms / 1000)); b = idx[-1] + 1
    return x[a:b]
def fade(x, in_ms=4, out_ms=40):
    n_in, n_out = int(SR * in_ms / 1000), min(len(x) // 2, int(SR * out_ms / 1000))
    x = x.copy(); x[:n_in] *= np.linspace(0, 1, n_in); x[-n_out:] *= np.linspace(1, 0, n_out) ** 2
    return x
def peak(x, db): return x * (10 ** (db / 20) / max(1e-6, np.abs(x).max()))
info = {}
# id: (maxlängd s, toppnivå dB, uttoning ms)
SPEC = {"cast": (0.85, -8, 80), "landing": (0.7, -7, 80), "bite": (0.4, -8, 50), "hooked": (0.65, -6, 60),
        "reel-click": (0.22, -11, 30), "surface": (1.1, -7, 120), "snap": (0.4, -7, 60)}
for k, (maxs, db, fo) in SPEC.items():
    x = trim(load(f"{RAW}/{k}.mp3"), thr_db=-52 if k == "snap" else -40)
    x = x[: int(SR * maxs)]
    x = fade(peak(x, db), out_ms=fo)
    save(x, k); info[k] = round(len(x) / SR, 3)
# Vevklicket: klippet har ett mekaniskt förlopp och sist ett ensamt klick efter en tyst lucka; bara det ensamma klicket används.
x = load(f"{RAW}/reel-click.mp3")
seg = x[int(0.29 * SR):]
i = int(np.argmax(np.abs(seg)))
click = seg[max(0, i - int(0.006 * SR)): i + int(0.11 * SR)]
click = fade(peak(click, -11), in_ms=2, out_ms=60)
save(click, "reel-click"); info["reel-click"] = round(len(click) / SR, 3)
# Slirbromsens första ljud (används inte sedan 2026-12-30, se creak.py): sömlös loop med överblandning, och 0,15 s marginal på båda sidor (MP3:ns avkodarfördröjning hamnar i marginalen).
x = load(f"{RAW}/drag.mp3")
x = x[int(0.05 * SR): len(x) - int(0.05 * SR)]
xf = int(0.25 * SR)
L = len(x) - xf
loop = x[:L].copy()
w = np.linspace(0, 1, xf)
loop[:xf] = x[:xf] * np.sqrt(w) + x[L:L + xf] * np.sqrt(1 - w)
loop = peak(loop, -12)
m = int(0.15 * SR)
file = np.concatenate([loop[-m:], loop, loop[:m]])
save(file, "drag")
seam = float(np.abs(loop[-1] - loop[0])); step = float(np.median(np.abs(np.diff(loop))))
info["drag"] = {"loopStart": 0.15, "loopEnd": round(0.15 + L / SR, 5), "seamJump": round(seam, 4), "medianStep": round(step, 4)}
print(json.dumps(info))
