"""
Generates studio-crafted, multi-layered arcade fighting game SFX (.wav)
for Emil vs Jariko 3D into public/audio/.
Zero external dependencies (uses Python stdlib: math, random, struct, wave).
"""
import math
import os
import random
import struct
import wave

SR = 44100
OUT_DIR = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "public", "audio"))
os.makedirs(OUT_DIR, exist_ok=True)


def clamp(v, lo=-1.0, hi=1.0):
    return lo if v < lo else (hi if v > hi else v)


def soft_clip(v, drive=1.5):
    return math.tanh(v * drive) / math.tanh(drive)


def save_wav(filename, samples):
    path = os.path.join(OUT_DIR, filename)
    # Normalize peak to -1.5 dB (~0.84)
    peak = max((abs(s) for s in samples), default=1.0)
    scale = 0.84 / peak if peak > 1e-6 else 1.0
    with wave.open(path, "w") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        frames = bytearray()
        for s in samples:
            val = int(clamp(s * scale) * 32767)
            frames += struct.pack("<h", val)
        wf.writeframes(frames)
    print(f"Generated {filename} ({len(samples)/SR:.2f}s)")


def lowpass(samples, cutoff_hz):
    rc = 1.0 / (2.0 * math.pi * cutoff_hz)
    dt = 1.0 / SR
    alpha = dt / (rc + dt)
    out = [0.0] * len(samples)
    y = 0.0
    for i, x in enumerate(samples):
        y += alpha * (x - y)
        out[i] = y
    return out


def highpass(samples, cutoff_hz):
    rc = 1.0 / (2.0 * math.pi * cutoff_hz)
    dt = 1.0 / SR
    alpha = rc / (rc + dt)
    out = [0.0] * len(samples)
    y = 0.0
    prev_x = 0.0
    for i, x in enumerate(samples):
        y = alpha * (y + x - prev_x)
        prev_x = x
        out[i] = y
    return out


def add_reverb(samples, delay_ms=28, decay=0.28):
    d = int(SR * delay_ms / 1000)
    out = list(samples)
    for i in range(d, len(out)):
        out[i] += out[i - d] * decay
    return out


def gen_punch_light(seed=1):
    rng = random.Random(seed)
    n = int(SR * 0.16)
    s = [0.0] * n
    noise = [rng.uniform(-1, 1) for _ in range(n)]
    crack = highpass(lowpass(noise, 3400 + seed * 350), 900)
    phase = 0.0
    for i in range(n):
        t = i / SR
        # Pitch-dropping sub body thump
        freq = 155 * math.exp(-t * 28) + 48
        phase += 2 * math.pi * freq / SR
        body = math.sin(phase) * math.exp(-t * 22) * 0.85
        # Slap transient
        slap = crack[i] * math.exp(-t * 48) * 1.15
        s[i] = soft_clip(body + slap, 1.8)
    return s


def gen_punch_heavy(seed=1):
    rng = random.Random(10 + seed)
    n = int(SR * 0.34)
    s = [0.0] * n
    noise = [rng.uniform(-1, 1) for _ in range(n)]
    crunch = lowpass(noise, 2600 + seed * 250)
    phase = 0.0
    phase2 = 0.0
    for i in range(n):
        t = i / SR
        # Massive arcade sub-drop
        freq = 210 * math.exp(-t * 22) + 34
        phase += 2 * math.pi * freq / SR
        # Metallic impact overtone
        phase2 += 2 * math.pi * (420 * math.exp(-t * 14) + 110) / SR
        body = math.sin(phase) * math.exp(-t * 10) * 1.1
        punch = math.sin(phase2) * math.exp(-t * 24) * 0.45
        smack = crunch[i] * math.exp(-t * 20) * 1.1
        s[i] = soft_clip(body + punch + smack, 2.5)
    return add_reverb(s, 32, 0.25)


def gen_whoosh(seed=1):
    rng = random.Random(20 + seed)
    n = int(SR * 0.15)
    noise = [rng.uniform(-1, 1) for _ in range(n)]
    filt = highpass(lowpass(noise, 1800 + seed * 300), 320)
    out = []
    for i in range(n):
        t = i / n
        env = math.sin(math.pi * t) ** 1.4
        out.append(filt[i] * env * 0.8)
    return out


def gen_jump(is_double=False):
    n = int(SR * 0.17)
    s = [0.0] * n
    phase = 0.0
    f0 = 260 if not is_double else 390
    f1 = 620 if not is_double else 920
    for i in range(n):
        t = i / SR
        u = i / n
        freq = f0 + (f1 - f0) * (u ** 0.7)
        phase += 2 * math.pi * freq / SR
        env = math.sin(math.pi * min(1.0, u * 1.2)) * math.exp(-t * 8)
        tone = (math.sin(phase) * 0.7 + math.sin(phase * 2) * 0.25)
        s[i] = tone * env
    return s


def gen_land():
    rng = random.Random(33)
    n = int(SR * 0.11)
    noise = lowpass([rng.uniform(-1, 1) for _ in range(n)], 480)
    phase = 0.0
    s = [0.0] * n
    for i in range(n):
        t = i / SR
        freq = 95 * math.exp(-t * 30) + 32
        phase += 2 * math.pi * freq / SR
        s[i] = soft_clip(math.sin(phase) * math.exp(-t * 32) * 0.9 + noise[i] * math.exp(-t * 35) * 0.8, 1.5)
    return s


def gen_dash():
    rng = random.Random(44)
    n = int(SR * 0.18)
    noise = highpass(lowpass([rng.uniform(-1, 1) for _ in range(n)], 4200), 700)
    phase = 0.0
    s = [0.0] * n
    for i in range(n):
        t = i / SR
        u = i / n
        freq = 540 * math.exp(-t * 14) + 140
        phase += 2 * math.pi * freq / SR
        s[i] = (math.sin(phase) * 0.35 + noise[i] * 0.75) * math.exp(-t * 14) * min(1.0, u * 12)
    return s


def gen_special():
    rng = random.Random(55)
    n = int(SR * 0.52)
    noise = lowpass([rng.uniform(-1, 1) for _ in range(n)], 2200)
    p1 = p2 = 0.0
    s = [0.0] * n
    for i in range(n):
        t = i / SR
        # Energy sweep + power chord burst
        f1 = 220 + 680 * (1 - math.exp(-t * 6))
        f2 = f1 * 1.5
        p1 += 2 * math.pi * f1 / SR
        p2 += 2 * math.pi * f2 / SR
        burst = math.exp(-t * 5.2) * (math.sin(p1) * 0.6 + math.sin(p2) * 0.4 + math.sin(p1 * 0.5) * 0.5)
        boom = noise[i] * math.exp(-t * 9.0) * 0.7
        s[i] = soft_clip(burst + boom, 2.0)
    return add_reverb(s, 40, 0.32)


def gen_wheelchair_crash(seed=1):
    rng = random.Random(60 + seed)
    n = int(SR * 0.38)
    noise = highpass(lowpass([rng.uniform(-1, 1) for _ in range(n)], 3200), 600)
    p_boing = p_bell = 0.0
    s = [0.0] * n
    for i in range(n):
        t = i / SR
        # Comic rubber squeak + metallic rattle + boing
        boing_f = 180 + 110 * math.sin(t * 36) * math.exp(-t * 6)
        p_boing += 2 * math.pi * boing_f / SR
        bell_f = 1180 + seed * 140
        p_bell += 2 * math.pi * bell_f / SR
        boing = math.sin(p_boing) * math.exp(-t * 7) * 0.65
        metal = (math.sin(p_bell) + 0.5 * math.sin(p_bell * 2.37)) * math.exp(-t * 14) * 0.45
        crash = noise[i] * math.exp(-t * 18) * 0.9
        s[i] = soft_clip(boing + metal + crash, 1.8)
    return s


def gen_lava_burn():
    rng = random.Random(77)
    n = int(SR * 0.48)
    noise = [rng.uniform(-1, 1) for _ in range(n)]
    rumble = lowpass(noise, 240)
    sizzle = highpass(lowpass(noise, 5500), 1600)
    s = [0.0] * n
    for i in range(n):
        t = i / SR
        env = math.exp(-t * 4.5)
        s[i] = soft_clip(rumble[i] * 2.2 * env + sizzle[i] * 0.65 * env, 2.0)
    return s


def gen_ko_bell():
    """Classic boxing/arcade DING-DING-DING + sub impact!"""
    n = int(SR * 0.95)
    s = [0.0] * n
    hits = [0.0, 0.16, 0.32]
    for i in range(n):
        t = i / SR
        val = 0.0
        # Sub boom on first hit
        if t < 0.4:
            val += math.sin(2 * math.pi * (90 * math.exp(-t * 12) + 32) * t) * math.exp(-t * 7) * 0.8
        for h in hits:
            if t >= h:
                dt = t - h
                env = math.exp(-dt * 5.2)
                # Inharmonic metallic bell partials
                bell = (
                    math.sin(2 * math.pi * 880 * dt) * 0.6 +
                    math.sin(2 * math.pi * 1765 * dt) * 0.35 +
                    math.sin(2 * math.pi * 2640 * dt) * 0.25 +
                    math.sin(2 * math.pi * 3920 * dt) * 0.15
                )
                val += bell * env * 0.45
        s[i] = soft_clip(val, 1.5)
    return add_reverb(s, 45, 0.3)


def gen_taunt_horn():
    """Dominican/arcade DJ airhorn: BWA-BWA-BWAAA!"""
    n = int(SR * 0.68)
    s = [0.0] * n
    pulses = [(0.0, 0.12), (0.15, 0.27), (0.30, 0.65)]
    for i in range(n):
        t = i / SR
        amp = 0.0
        for a, b in pulses:
            if a <= t <= b:
                dt = t - a
                amp = min(1.0, dt * 45) * (1.0 if t < b - 0.03 else max(0.0, (b - t) / 0.03))
        if amp > 0:
            # Sawtooth-like brass cluster (detuned horns)
            f = 415.0 * (1.0 + 0.015 * math.sin(t * 22))
            v = 0.0
            for det in (0.992, 1.0, 1.008, 1.498):
                for h in range(1, 6):
                    v += math.sin(2 * math.pi * f * det * h * t) / h
            s[i] = soft_clip(v * 0.22 * amp, 2.2)
    return add_reverb(s, 35, 0.25)


def gen_combo_chime():
    n = int(SR * 0.22)
    s = [0.0] * n
    for i in range(n):
        t = i / SR
        f = 587.33 if t < 0.07 else 880.0
        env = math.exp(-((t % 0.07) if t < 0.07 else (t - 0.07)) * 16)
        s[i] = (math.sin(2 * math.pi * f * t) * 0.7 + math.sin(2 * math.pi * f * 2 * t) * 0.25) * env
    return s


def gen_victory_fanfare():
    notes = [(523.25, 0.0, 0.14), (659.25, 0.13, 0.27), (783.99, 0.26, 0.40), (1046.5, 0.39, 0.95)]
    n = int(SR * 1.05)
    s = [0.0] * n
    for i in range(n):
        t = i / SR
        val = 0.0
        for freq, a, b in notes:
            if a <= t <= b:
                dt = t - a
                env = min(1.0, dt * 40) * math.exp(-dt * 2.8)
                # Bright arcade brass
                tone = (
                    math.sin(2 * math.pi * freq * dt) * 0.6 +
                    math.sin(2 * math.pi * freq * 2 * dt) * 0.3 +
                    math.sin(2 * math.pi * freq * 3 * dt) * 0.15 +
                    math.sin(2 * math.pi * freq * 0.5 * dt) * 0.35
                )
                val += tone * env * 0.5
        s[i] = soft_clip(val, 1.4)
    return add_reverb(s, 55, 0.32)


def gen_ui_click():
    n = int(SR * 0.055)
    s = [0.0] * n
    for i in range(n):
        t = i / SR
        s[i] = math.sin(2 * math.pi * (820 + t * 2400) * t) * math.exp(-t * 75)
    return s


if __name__ == "__main__":
    for k in (1, 2, 3):
        save_wav(f"punch_light_{k}.wav", gen_punch_light(k))
    for k in (1, 2):
        save_wav(f"punch_heavy_{k}.wav", gen_punch_heavy(k))
        save_wav(f"whoosh_{k}.wav", gen_whoosh(k))
        save_wav(f"wheelchair_crash_{k}.wav", gen_wheelchair_crash(k))
    save_wav("jump.wav", gen_jump(False))
    save_wav("double_jump.wav", gen_jump(True))
    save_wav("land.wav", gen_land())
    save_wav("dash.wav", gen_dash())
    save_wav("special.wav", gen_special())
    save_wav("lava_burn.wav", gen_lava_burn())
    save_wav("ko_bell.wav", gen_ko_bell())
    save_wav("taunt_horn.wav", gen_taunt_horn())
    save_wav("combo.wav", gen_combo_chime())
    save_wav("victory.wav", gen_victory_fanfare())
    save_wav("ui_click.wav", gen_ui_click())
    print("ALL GAME SFX WAV FILES GENERATED!")
