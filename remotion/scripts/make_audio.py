#!/usr/bin/env python3
"""Deterministic music bed + SFX for the ProofLoop demo video.

Everything is synthesized from fixed oscillators and a fixed-seed noise table, then
encoded to MP3 with ffmpeg. No external samples, no runtime randomness.
Timeline matches src/timeline.ts exactly (100 BPM, 0.6s beat, 2.4s bar).
"""
import math
import os
import subprocess
import tempfile
import wave
from pathlib import Path

import numpy as np

SR = 48000
BPM = 100.0
BEAT = 60.0 / BPM       # 0.6 s
BAR = 4 * BEAT          # 2.4 s
DUR = 71.6
N = int(round(SR * DUR))

SECTIONS = {
    "hook": (0.0, 4.8),
    "claim": (4.8, 10.4),
    "attempt1": (10.4, 22.8),
    "fail": (22.8, 31.6),
    "fix": (31.6, 37.2),
    "attempt2": (37.2, 48.4),
    "pass": (48.4, 56.8),
    "receipt": (56.8, 64.6),
    "end": (64.6, 71.6),
}

HERE = Path(__file__).resolve().parent
OUT = HERE.parent / "public" / "audio"
OUT.mkdir(parents=True, exist_ok=True)

rng = np.random.default_rng(20261231)

# ----------------------------------------------------------------------------- helpers

def hz(m: float) -> float:
    return 440.0 * (2.0 ** ((m - 69.0) / 12.0))

def tarr(n: int) -> np.ndarray:
    return np.arange(n, dtype=np.float64) / SR

def add(buf: np.ndarray, t: float, sig: np.ndarray, gain: float = 1.0, pan: float = 0.0):
    """Add mono or stereo signal to stereo buffer at time t (seconds)."""
    i0 = int(round(t * SR))
    if sig.ndim == 1:
        l = sig * (gain * math.sqrt((1.0 - pan) / 2.0 + 0.5 * (pan <= 0) * abs(pan)))
        r = sig * (gain * math.sqrt((1.0 + pan) / 2.0))
        sig2 = np.stack([sig * gain * math.cos((pan + 1) * math.pi / 4), sig * gain * math.sin((pan + 1) * math.pi / 4)], axis=1)
        sig = sig2
    else:
        sig = sig * gain
    n = sig.shape[0]
    if i0 < 0:
        sig = sig[-i0:]
        n = sig.shape[0]
        i0 = 0
    i1 = i0 + n
    if i0 >= buf.shape[0]:
        return
    if i1 > buf.shape[0]:
        sig = sig[: buf.shape[0] - i0]
        i1 = buf.shape[0]
    buf[i0:i1] += sig.astype(np.float32)

def env_ar(n: int, attack: float, release: float) -> np.ndarray:
    e = np.ones(n, dtype=np.float64)
    a = min(int(attack * SR), n)
    r = min(int(release * SR), n)
    if a > 0:
        e[:a] *= 0.5 - 0.5 * np.cos(np.linspace(0, math.pi, a))
    if r > 0:
        e[n - r:] *= 0.5 + 0.5 * np.cos(np.linspace(0, math.pi, r))
    return e

def smooth_lp(x: np.ndarray, cutoff_hz: float) -> np.ndarray:
    """Simple one-pole lowpass, vectorized via cumulative filter approximation (FFT)."""
    X = np.fft.rfft(x)
    f = np.fft.rfftfreq(len(x), 1.0 / SR)
    H = 1.0 / (1.0 + (f / max(cutoff_hz, 1.0)) ** 2)
    return np.fft.irfft(X * H, n=len(x))

def band_noise(n: int, lo: float, hi: float) -> np.ndarray:
    w = rng.standard_normal(n)
    X = np.fft.rfft(w)
    f = np.fft.rfftfreq(n, 1.0 / SR)
    H = np.exp(-0.5 * ((np.log(np.maximum(f, 1.0)) - math.log(math.sqrt(lo * hi))) / 0.55) ** 2)
    X = X * H
    y = np.fft.irfft(X, n=n)
    return y / (np.max(np.abs(y)) + 1e-9)

# ----------------------------------------------------------------------------- chords

CHORDS = {
    "Dm": [50, 53, 57, 60, 64],   # D3 F3 A3 C4 E4 (Dm9)
    "Bb": [46, 50, 53, 57, 60],   # Bb2 D3 F3 A3 C4 (Bbmaj9)
    "F":  [53, 57, 60, 64, 67],   # F3 A3 C4 E4 G4 (Fmaj9)
    "C":  [48, 52, 55, 60, 62],   # C3 E3 G3 C4 D4 (Cadd9)
    "Gm": [43, 46, 50, 53, 57],
}
ROOT = {"Dm": 38, "Bb": 34, "F": 41, "C": 36, "Gm": 43}  # bass roots (D2, Bb1, F2, C2, G2)

def bar_chords(start: float, end: float, names: list[str], bars_per_chord: int = 1):
    out = []
    t = start
    i = 0
    while t < end - 1e-6:
        name = names[i % len(names)]
        seg_end = min(t + BAR * bars_per_chord, end)
        out.append((t, seg_end, name))
        t = seg_end
        i += 1
    return out

PAD_SEGS = []
PAD_SEGS += bar_chords(0.0, 4.8, ["Dm", "Bb"])
PAD_SEGS += bar_chords(4.8, 22.8, ["Dm", "Bb", "F", "C"])
PAD_SEGS += bar_chords(22.8, 31.6, ["Dm", "Bb", "Dm", "Bb"])
PAD_SEGS += bar_chords(31.6, 37.2, ["Dm", "Bb", "C"])
PAD_SEGS += bar_chords(37.2, 48.4, ["F", "C", "Dm", "Bb"])
PAD_SEGS += bar_chords(48.4, 56.8, ["F", "C", "Dm", "Bb"])
PAD_SEGS += bar_chords(56.8, 64.6, ["F", "C", "Dm", "Bb"])
PAD_SEGS += [(64.6, 65.8, "Bb"), (65.8, 67.0, "C"), (67.0, 71.6, "F")]

# ----------------------------------------------------------------------------- buses

drums = np.zeros((N, 2), dtype=np.float32)
bass = np.zeros((N, 2), dtype=np.float32)
pad = np.zeros((N, 2), dtype=np.float32)
arp = np.zeros((N, 2), dtype=np.float32)
fx = np.zeros((N, 2), dtype=np.float32)
bell = np.zeros((N, 2), dtype=np.float32)

KICK_TIMES = []
KICK_DEPTH = []  # sidechain depth per kick

def synth_kick(punch: float = 1.0, length: float = 0.38) -> np.ndarray:
    n = int(length * SR)
    t = tarr(n)
    f = 46.0 + 130.0 * np.exp(-t / 0.028) * punch
    phase = 2 * np.pi * np.cumsum(f) / SR
    body = np.sin(phase) * np.exp(-t / 0.13)
    click = rng.standard_normal(n) * np.exp(-t / 0.004) * 0.25
    return (body + click) * (1.0 - np.exp(-t / 0.002))

def add_kick(t: float, gain: float = 0.7, depth: float = 0.4):
    k = synth_kick()
    add(drums, t, k, gain)
    KICK_TIMES.append(t)
    KICK_DEPTH.append(depth)

def synth_clap() -> np.ndarray:
    n = int(0.22 * SR)
    t = tarr(n)
    nz = band_noise(n, 900, 6500)
    e = np.zeros(n)
    for dt, a in [(0.0, 1.0), (0.011, 0.7), (0.023, 0.55)]:
        m = t >= dt
        e[m] += a * np.exp(-(t[m] - dt) / 0.02)
    e += 0.35 * np.exp(-t / 0.09)
    return nz * e

def synth_hat(open_hat: bool = False, acc: float = 1.0) -> np.ndarray:
    n = int((0.22 if open_hat else 0.07) * SR)
    t = tarr(n)
    nz = rng.standard_normal(n)
    # highpass via first difference twice
    hp = np.diff(np.concatenate([[0.0], nz]))
    hp = np.diff(np.concatenate([[0.0], hp]))
    hp = hp / (np.max(np.abs(hp)) + 1e-9)
    return hp * np.exp(-t / (0.075 if open_hat else 0.022)) * acc

def synth_snare() -> np.ndarray:
    n = int(0.25 * SR)
    t = tarr(n)
    body = np.sin(2 * np.pi * (185 * t + 30 * np.exp(-t / 0.02) * 0.0)) * np.exp(-t / 0.05) * 0.5
    nz = band_noise(n, 1200, 9000) * np.exp(-t / 0.075)
    return body + nz

clap = synth_clap()
snare = synth_snare()

def synth_bass(midi: float, dur: float, grit: float = 0.0) -> np.ndarray:
    n = int(dur * SR)
    t = tarr(n)
    f = hz(midi)
    phase = 2 * np.pi * f * t
    sig = np.sin(phase) + 0.36 * np.sin(2 * phase) + 0.14 * np.sin(3 * phase) + 0.05 * np.sin(4 * phase)
    if grit > 0:
        sig = np.tanh(sig * (1.0 + 2.5 * grit))
    e = env_ar(n, 0.008, 0.06) * (1.0 - 0.35 * np.exp(-t / 0.18))
    return sig * e

def synth_pluck(midi: float, dur: float = 0.45, bright: float = 0.5) -> np.ndarray:
    n = int(dur * SR)
    t = tarr(n)
    f = hz(midi)
    phase = 2 * np.pi * f * t
    sig = np.sin(phase) + bright * 0.5 * np.sin(2 * phase) + bright * 0.28 * np.sin(3 * phase) + bright * 0.12 * np.sin(4.5 * phase)
    e = (1 - np.exp(-t / 0.004)) * np.exp(-t / (0.11 + 0.1 * (1 - bright)))
    return sig * e

def synth_pad_chord(notes: list[int], dur: float, bright: float = 0.5) -> np.ndarray:
    tail = 0.55
    n = int((dur + tail) * SR)
    t = tarr(n)
    L = np.zeros(n, dtype=np.float64)
    R = np.zeros(n, dtype=np.float64)
    for idx, m in enumerate(notes):
        f0 = hz(m)
        for h in range(1, 7):
            amp = (1.0 / (h ** 1.55)) * (0.55 + 0.45 * bright if h > 1 else 1.0)
            det = 0.0035 * h
            pL = 2 * np.pi * f0 * h * (1 - det) * t + 0.7 * idx + 0.3 * h
            pR = 2 * np.pi * f0 * h * (1 + det) * t + 0.9 * idx + 0.5 * h
            L += amp * np.sin(pL)
            R += amp * np.sin(pR)
    e = env_ar(n, 0.28, tail)
    lfo = 1.0 + 0.06 * np.sin(2 * np.pi * 0.21 * t + notes[0])
    L *= e * lfo / len(notes)
    R *= e * lfo / len(notes)
    return np.stack([L, R], axis=1)

def synth_bell(midi: float, dur: float = 1.6, gain: float = 1.0) -> np.ndarray:
    n = int(dur * SR)
    t = tarr(n)
    f = hz(midi)
    sig = np.zeros(n)
    for ratio, amp, dec in [(1.0, 1.0, 0.55), (2.0, 0.45, 0.32), (3.01, 0.22, 0.22), (4.2, 0.12, 0.14)]:
        sig += amp * np.sin(2 * np.pi * f * ratio * t) * np.exp(-t / dec)
    return sig * gain * (1 - np.exp(-t / 0.003))

def synth_riser(dur: float, tone: float = 0.0) -> np.ndarray:
    n = int(dur * SR)
    t = tarr(n)
    u = t / dur
    nz = rng.standard_normal(n)
    # progressively brighter noise
    lo = smooth_lp(nz, 1800)
    hi = nz - lo
    sig = (0.35 * lo + 0.65 * hi * (u ** 1.5)) * (u ** 2.2)
    if tone > 0:
        f = tone * (2 ** (u * 1.0))
        sig += 0.35 * np.sin(2 * np.pi * np.cumsum(f) / SR) * (u ** 2.4)
    return sig * (1.0 + 0.0)

def synth_whoosh(dur: float) -> np.ndarray:
    n = int(dur * SR)
    t = tarr(n)
    u = t / dur
    env = np.sin(np.pi * u) ** 1.8
    center = 400 + 2600 * np.sin(np.pi * u) ** 1.3
    noise = rng.standard_normal(n)
    # crude swept band: modulate lowpass + highpass mix
    lp = np.zeros(n)
    # simple time-varying one pole implemented in chunks
    y = 0.0
    alpha = 2 * np.pi * center / SR
    alpha = np.clip(alpha, 0.01, 1.0)
    for i in range(n):
        y += alpha[i] * (noise[i] - y)
        lp[i] = y
    bp = lp - smooth_lp(lp, 250)
    bp = bp / (np.max(np.abs(bp)) + 1e-9)
    sig = bp * env
    pan = np.linspace(-0.8, 0.8, n)
    L = sig * np.cos((pan + 1) * np.pi / 4)
    R = sig * np.sin((pan + 1) * np.pi / 4)
    return np.stack([L, R], axis=1)

def synth_impact(dur: float = 1.2, pitch: float = 52.0) -> np.ndarray:
    n = int(dur * SR)
    t = tarr(n)
    f = pitch * (1 + 1.6 * np.exp(-t / 0.035))
    sub = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.32)
    thud = rng.standard_normal(n) * np.exp(-t / 0.018) * 0.5
    nz = band_noise(n, 2000, 9000) * np.exp(-t / 0.25) * 0.18
    sig = sub + thud + nz
    sig *= 1 - np.exp(-t / 0.0015)
    # slight stereo width on the tail
    L = sig + 0.12 * nz
    R = sig - 0.12 * nz
    return np.stack([L, R], axis=1)

# ----------------------------------------------------------------------------- arrangement

# ---- Intro (0 - 4.8)
for t in [2.4, 3.0, 3.6]:
    add_kick(t, gain=0.42, depth=0.22)
add(fx, 3.9, synth_riser(0.9, tone=220.0), 0.45)

# ---- Groove sections
def add_groove(start: float, end: float, style: str):
    """style: 'a1' | 'a2' | 'pass' | 'receipt' | 'fix'"""
    n_beats = int(round((end - start) / BEAT))
    for b in range(n_beats):
        t = start + b * BEAT
        beat_in_bar = b % 4
        full_beat = (t - start) / BEAT
        # --- kicks
        if style == "fix":
            prog = (t - start) / (end - start)
            add_kick(t, gain=0.28 + 0.42 * prog, depth=0.3 + 0.12 * prog)
        elif style in ("a1", "a2", "pass", "receipt"):
            add_kick(t, gain=0.66 if style != "receipt" else 0.6, depth=0.42 if style != "pass" else 0.46)
            if style in ("a2", "pass") and beat_in_bar == 3:
                # syncopated pickup kick
                add_kick(t + 0.5 * BEAT, gain=0.34, depth=0.18)
        # --- claps / snare on 2 and 4
        if style in ("a2", "pass", "receipt") and beat_in_bar in (1, 3):
            add(drums, t, clap, 0.34 if style != "receipt" else 0.26, pan=0.06)
            add(drums, t, snare, 0.16, pan=-0.05)
        if style == "a1" and beat_in_bar in (1, 3) and (t - start) > 2.0:
            add(drums, t, clap, 0.2, pan=0.05)
        # --- hats (8ths / 16ths)
        hat_events = []
        if style in ("a1", "a2", "pass", "receipt"):
            hat_events.append((0.5 * BEAT, 0.15 if style != "pass" else 0.18, False))
            if style in ("a2", "pass", "receipt"):
                hat_events.append((0.25 * BEAT, 0.07, False))
                hat_events.append((0.75 * BEAT, 0.09, False))
            if style == "pass" and beat_in_bar in (1, 3):
                hat_events.append((0.5 * BEAT, 0.12, True))
        elif style == "fix":
            prog = (t - start) / (end - start)
            for k in range(4):
                hat_events.append((k * 0.25 * BEAT, 0.03 + 0.07 * prog, False))
        for dt, g, op in hat_events:
            add(drums, t + dt, synth_hat(op, acc=g + 0.05), 1.0, pan=0.28 if abs(dt - 0.25 * BEAT) < 1e-6 else -0.22)

# find bass root + chord for time t
def chord_at(t: float):
    for (s, e, name) in PAD_SEGS:
        if s - 1e-6 <= t < e - 1e-6:
            return s, e, name
    return PAD_SEGS[-1]

def add_bass_section(start: float, end: float, style: str):
    step = BEAT / 2  # 8th notes
    n_steps = int(round((end - start) / step))
    for i in range(n_steps):
        t = start + i * step
        _, _, name = chord_at(t)
        root = ROOT[name]
        # pattern: root, root, octave, root, fifth-ish / root, octave...
        if style == "fail":
            if i % 4 == 0:
                midi = root
                add(bass, t, synth_bass(midi, 1.0, grit=0.55), 0.62, pan=0.0)
            continue
        if style == "end":
            continue
        pat = [0, 0, 12, 0, 0, 7, 12, 0]
        off = pat[i % 8]
        midi = root + off
        if style == "fix":
            prog = (t - start) / (end - start)
            g = 0.25 + 0.45 * prog
            dur = step * 0.95
        else:
            g = 0.62 if style != "receipt" else 0.55
            dur = step * 0.92
        grit = 0.25 if style in ("a2", "pass") else 0.12
        add(bass, t, synth_bass(midi, dur, grit=grit), g, pan=0.0)

def add_arp_section(start: float, end: float, style: str):
    if style == "fail":
        return
    step = BEAT / 4  # 16th
    n_steps = int(round((end - start) / step))
    for i in range(n_steps):
        t = start + i * step
        cs, ce, name = chord_at(t)
        notes = CHORDS[name]
        if style == "fix":
            prog = (t - start) / (end - start)
            if i % 2 == 1 and prog < 0.5:
                continue
            pattern = [0, 2, 1, 3, 2, 4, 3, 1]
            midi = notes[pattern[i % 8]] + 12 + (12 if prog > 0.75 else 0)
            g = 0.18 + 0.25 * prog
            dur = 0.28
            bright = 0.55
        elif style == "a1":
            if i % 2 == 1:
                continue
            pattern = [0, 2, 1, 3, 4, 2, 3, 1]
            midi = notes[pattern[i % 8]] + 12
            g = 0.24 if i % 4 == 0 else 0.19
            dur = 0.35
            bright = 0.42
        elif style == "a2":
            pattern = [0, 2, 1, 3, 2, 4, 3, 1]
            midi = notes[pattern[i % 8]] + 12
            g = 0.27 if i % 4 == 0 else 0.2
            dur = 0.3
            bright = 0.58
        elif style == "pass":
            pattern = [0, 2, 1, 3, 2, 4, 3, 2]
            midi = notes[pattern[i % 8]] + 12
            if i % 2 == 0:
                midi += 12
            g = 0.27 if i % 4 == 0 else 0.21
            dur = 0.32
            bright = 0.75
        else:  # receipt
            if i % 2 == 1:
                continue
            pattern = [0, 2, 1, 3, 4, 2, 3, 1]
            midi = notes[pattern[i % 8]] + 12
            g = 0.2
            dur = 0.35
            bright = 0.45
        sig = synth_pluck(midi, dur, bright) * g
        p = 0.35 if i % 2 == 0 else -0.35
        add(arp, t, sig, 1.0, pan=p)
        # dotted-8th ping-pong delay
        add(arp, t + 0.45, sig, 0.3, pan=-p)
        add(arp, t + 0.9, sig, 0.12, pan=p)

def add_pad_section(start: float, end: float, bright: float, gain: float):
    for (s, e, name) in PAD_SEGS:
        if e <= start + 1e-6 or s >= end - 1e-6:
            continue
        cs = max(s, start)
        ce = min(e, end)
        if ce - cs < 0.2:
            continue
        chord = synth_pad_chord(CHORDS[name], ce - cs, bright=bright)
        # fade segment edges if clipped by section
        if s < start - 1e-6:
            # add directly at cs but chord already underway: just add from start
            pass
        add(pad, cs, chord, gain)

# ---- Build groove parts
# intro pad & arp
add_pad_section(0.0, 4.8, bright=0.35, gain=0.78)
# sparse arp intro (8ths)
for i in range(0, 16, 2):
    t = i * (BEAT / 2)
    cs, ce, name = chord_at(t)
    notes = CHORDS[name]
    midi = notes[[0, 2, 1, 3][(i // 2) % 4]] + 12
    sig = synth_pluck(midi, 0.4, 0.35) * 0.2
    add(arp, t, sig, 1.0, pan=0.3 if i % 4 == 0 else -0.3)
    add(arp, t + 0.45, sig, 0.25, pan=-0.2)

# attempt 1 (10.4 - 22.8): groove starts at 4.8 actually —"claim" is 4.8-10.4 and attempt1 runs 10.4-22.8
add_groove(4.8, 22.8, "a1")
add_bass_section(4.8, 22.8, "a1")
add_arp_section(4.8, 10.4, "a1")
add_arp_section(10.4, 22.8, "a1")
add_pad_section(4.8, 22.8, bright=0.42, gain=0.82)

# FAIL (22.8 - 31.6): half-time dark
for b in range(0, 8):
    t = 22.8 + b * 2 * BEAT  # every 1.2s
    add_kick(t, gain=0.72, depth=0.5)
    if b % 2 == 1:
        add(drums, t + 0.9, synth_kick(0.7, 0.3), 0.3)
        add(drums, t + 0.6, synth_hat(False, 0.1), 1.0, pan=0.2)
# dark tom hits / impacts at bar starts
for t in [22.8, 25.2, 27.6, 30.0]:
    add(fx, t, synth_impact(1.1, pitch=44.0), 0.32)
add_bass_section(22.8, 31.6, "fail")
add_pad_section(22.8, 31.6, bright=0.28, gain=1.0)
# sparse dark arp
for i in range(0, int((31.6 - 22.8) / (BEAT))):
    t = 22.8 + i * BEAT
    if i % 2 == 0:
        cs, ce, name = chord_at(t)
        midi = CHORDS[name][1] + 12
        sig = synth_pluck(midi, 0.5, 0.3) * 0.17
        add(arp, t, sig, 1.0, pan=-0.3 if i % 4 == 0 else 0.3)
        add(arp, t + 0.45, sig, 0.28, pan=0.25)
        add(arp, t + 0.9, sig, 0.12, pan=-0.25)
add(fx, 30.5, synth_riser(1.0, tone=146.8), 0.4)

# FIX (31.6 - 37.2): build
add_groove(31.6, 37.2, "fix")
add_bass_section(31.6, 37.2, "fix")
add_arp_section(31.6, 37.2, "fix")
add_pad_section(31.6, 37.2, bright=0.5, gain=0.8)
add(fx, 36.2, synth_riser(1.0, tone=293.66), 0.5)

# ATTEMPT 2 (37.2 - 48.4): lift
add_groove(37.2, 48.4, "a2")
add_bass_section(37.2, 48.4, "a2")
add_arp_section(37.2, 48.4, "a2")
add_pad_section(37.2, 48.4, bright=0.62, gain=0.85)

# PASS (48.4 - 56.8): peak
add_groove(48.4, 56.8, "pass")
add_bass_section(48.4, 56.8, "pass")
add_arp_section(48.4, 56.8, "pass")
add_pad_section(48.4, 56.8, bright=0.78, gain=0.9)

# RECEIPT (56.8 - 64.6): laid-back groove
add_groove(56.8, 64.6, "receipt")
add_bass_section(56.8, 64.6, "receipt")
add_arp_section(56.8, 64.6, "receipt")
add_pad_section(56.8, 64.6, bright=0.5, gain=0.8)

# END (64.6 - 71.6): resolve on F
add(fx, 64.6, synth_impact(1.4, pitch=48.0), 0.55)
for i in range(6):
    t = 64.6 + i * 1.2
    if t < 70.9:
        add_kick(t, gain=0.34 * (1 - i / 8), depth=0.2)
add_pad_section(64.6, 71.6, bright=0.55, gain=0.95)
# sustained soft bass roots under ending chords
for (s, e, name) in [(64.6, 65.8, "Bb"), (65.8, 67.0, "C"), (67.0, 71.6, "F")]:
    add(bass, s, synth_bass(ROOT[name], min(1.6, e - s), grit=0.05), 0.5)
# final bell melody (F major arpeggio)
for i, m in enumerate([77, 81, 84, 89, 84, 81, 77, 84, 89, 96]):
    t = 64.75 + i * 0.3
    if t < 70.6:
        add(bell, t, synth_bell(m, 1.8, gain=0.26 * (1 - i / 16)), pan=(-0.35 if i % 2 == 0 else 0.35))
        add(bell, t + 0.45, synth_bell(m, 1.4, gain=0.08), pan=(0.35 if i % 2 == 0 else -0.35))
# final sparkle pad high F
add(bell, 67.0, synth_bell(96, 3.0, gain=0.18), pan=0.0)

# ----------------------------------------------------------------------------- sidechain

side = np.ones(N, dtype=np.float32)
max_len = int(0.5 * SR)
tau = tarr(max_len)
shape = 1.0 - np.exp(-tau / 0.13)
for kt, depth in zip(KICK_TIMES, KICK_DEPTH):
    i0 = int(round(kt * SR))
    if i0 >= N:
        continue
    i1 = min(N, i0 + max_len)
    seg = 1.0 - depth * np.exp(-tau[: i1 - i0] / 0.12)
    side[i0:i1] = np.minimum(side[i0:i1], seg.astype(np.float32))

# ----------------------------------------------------------------------------- mix

def apply_side(buf: np.ndarray) -> np.ndarray:
    return buf * side[:, None]

music = (
    drums * 0.95
    + apply_side(bass) * 1.0
    + apply_side(pad) * 0.95
    + arp * 1.25
    + fx * 0.75
    + bell * 1.2
)

# gentle highpass to remove DC
for c in range(2):
    music[:, c] = music[:, c] - np.mean(music[:, c])

# master soft-knee gain, normalize peak to 0.9
peak = np.max(np.abs(music))
music = np.tanh(music / peak * 1.35) / np.tanh(1.35)
music = music / np.max(np.abs(music)) * 0.9
# fade edges: 15 ms in, 260 ms out
fade_in = int(0.015 * SR)
fade_out = int(0.26 * SR)
music[:fade_in] *= np.linspace(0, 1, fade_in)[:, None]
music[-fade_out:] *= (0.5 + 0.5 * np.cos(np.linspace(0, math.pi, fade_out)))[:, None]
# hard guarantee: final sample exactly zero
music[-1] = 0.0
music = music.astype(np.float32)

# ----------------------------------------------------------------------------- SFX

def stereo_peak_norm(x: np.ndarray, peak: float = 0.9) -> np.ndarray:
    p = np.max(np.abs(x)) + 1e-9
    return (x / p * peak).astype(np.float32)

sfx = {}
sfx["whoosh"] = stereo_peak_norm(synth_whoosh(0.55), 0.65)
# whoosh with reversed tail for transitions
imp = synth_impact(1.1, 50.0)
sfx["impact"] = stereo_peak_norm(imp, 0.92)
# fail sting: descending dark saw + sub
def make_fail():
    n = int(1.3 * SR)
    t = tarr(n)
    f = 130.0 * (2 ** (-0.9 * np.clip(t / 0.8, 0, 1)))
    ph = 2 * np.pi * np.cumsum(f) / SR
    saw = sum(np.sin(k * ph) / k for k in range(1, 8))
    sub = np.sin(2 * np.pi * 41.0 * t) * np.exp(-t / 0.5)
    e = (1 - np.exp(-t / 0.004)) * np.exp(-t / 0.55)
    noise = band_noise(n, 400, 3000) * np.exp(-t / 0.12) * 0.35
    sig = (saw * 0.35 + sub * 0.8) * e + noise
    return np.stack([sig, sig], axis=1)
sfx["fail"] = stereo_peak_norm(make_fail(), 0.85)
# pass chime: rising bell arpeggio
def make_chime():
    total = int(2.2 * SR)
    buf = np.zeros((total, 2), dtype=np.float64)
    for i, m in enumerate([77, 81, 84, 89, 93, 96]):
        s = synth_bell(m, 1.9, gain=0.8 * (1 - i * 0.08))
        pan = -0.5 + i * 0.2
        L = s * math.cos((pan + 1) * math.pi / 4)
        R = s * math.sin((pan + 1) * math.pi / 4)
        i0 = int(i * 0.085 * SR)
        i1 = min(total, i0 + len(s))
        buf[i0:i1, 0] += L[: i1 - i0]
        buf[i0:i1, 1] += R[: i1 - i0]
    return buf
sfx["chime"] = stereo_peak_norm(make_chime(), 0.8)
# pop for row reveals / counters
def make_pop(freq=740.0, dur=0.14):
    n = int(dur * SR)
    t = tarr(n)
    f = freq * (1 + 0.5 * np.exp(-t / 0.01))
    sig = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.035) * (1 - np.exp(-t / 0.001))
    return np.stack([sig, sig], axis=1)
sfx["pop"] = stereo_peak_norm(make_pop(760.0), 0.55)
# tick for receipt / quick ui
def make_tick():
    n = int(0.05 * SR)
    t = tarr(n)
    sig = rng.standard_normal(n) * np.exp(-t / 0.004)
    hp = np.diff(np.concatenate([[0.0], sig]))
    return np.stack([hp, hp], axis=1)
sfx["tick"] = stereo_peak_norm(make_tick(), 0.45)
# error buzz for broken-login toast moments
def make_buzz():
    n = int(0.42 * SR)
    t = tarr(n)
    sig = np.zeros(n)
    for i, (f, st) in enumerate([(155.0, 0.0), (116.0, 0.16)]):
        m = t >= st
        tt = t[m] - st
        tone = np.sign(np.sin(2 * np.pi * f * tt)) * 0.35 + np.sin(2 * np.pi * f * tt)
        sig[m] += tone * np.exp(-tt / 0.1) * (1 - np.exp(-tt / 0.003)) * (1.0 if i == 0 else 0.8)
    return np.stack([sig, sig], axis=1)
sfx["error"] = stereo_peak_norm(make_buzz(), 0.6)
# riser SFX for section transitions
sfx["riser"] = stereo_peak_norm(synth_riser(1.5, tone=146.83).astype(np.float32), 0.6)
# logo hit: warm major chord stab
def make_logo():
    n = int(2.4 * SR)
    t = tarr(n)
    sig = np.zeros(n)
    for m in [53, 57, 60, 65, 69, 72]:
        f = hz(m)
        sig += np.sin(2 * np.pi * f * t) * np.exp(-t / 0.9) * 0.4
        sig += np.sin(2 * np.pi * 2 * f * t) * np.exp(-t / 0.35) * 0.12
    sig *= (1 - np.exp(-t / 0.004))
    return np.stack([sig, sig], axis=1)
sfx["logo"] = stereo_peak_norm(make_logo(), 0.8)

# ----------------------------------------------------------------------------- write files

def write_wav(path: Path, data: np.ndarray):
    if data.ndim == 1:
        data = np.stack([data, data], axis=1)
    pcm = np.clip(data, -1.0, 1.0)
    pcm = (pcm * 32767.0).astype(np.int16)
    with wave.open(str(path), "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(pcm.tobytes())

def encode_mp3(wav_path: Path, mp3_path: Path, bitrate: str = "192k"):
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-i", str(wav_path), "-codec:a", "libmp3lame", "-b:a", bitrate, str(mp3_path)],
        check=True,
    )

with tempfile.TemporaryDirectory() as td:
    td = Path(td)
    wp = td / "music.wav"
    write_wav(wp, music)
    encode_mp3(wp, OUT / "music.mp3", "192k")
    print("music", OUT / "music.mp3", f"{DUR:.2f}s", "peak", float(np.max(np.abs(music))))
    for name, data in sfx.items():
        wp = td / f"{name}.wav"
        write_wav(wp, data)
        encode_mp3(wp, OUT / f"sfx-{name}.mp3", "160k")
        print("sfx", name, f"{data.shape[0] / SR:.2f}s")
