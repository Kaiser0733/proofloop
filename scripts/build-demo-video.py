#!/usr/bin/env python3
"""Build the 60-second ProofLoop demo video from the committed real run artifacts.

The edit is deterministic: every frame of proof footage comes from the real
Step 5 demo run (runs/demo/attempt-1, runs/demo/attempt-2) and slides are
rendered from values in runs/demo/run.json and runs/demo/usage.json.

Output: demo/proofloop-demo-60s.mp4 (1280x720, 30 fps, H.264 + silent AAC).
"""
import json
import subprocess
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parent.parent
BUILD = ROOT / ".video-build"
OUT = ROOT / "demo" / "proofloop-demo-60s.mp4"
W, H, FPS = 1280, 720, 30

FONT_DIR = Path("/usr/share/fonts/truetype/liberation")
MONO_DIR = Path("/usr/share/fonts/truetype/dejavu")
SANS_REG = FONT_DIR / "LiberationSans-Regular.ttf"
SANS_BOLD = FONT_DIR / "LiberationSans-Bold.ttf"
MONO_REG = FONT_DIR / "LiberationMono-Regular.ttf"
MONO_BOLD = FONT_DIR / "LiberationMono-Bold.ttf"

# Palette matched to the ProofLoop receipt page.
BG = (245, 247, 251)
INK = (15, 23, 42)
MUTED = (100, 116, 139)
CARD = (255, 255, 255)
BORDER = (226, 232, 240)
INDIGO = (79, 70, 229)
INDIGO_DARK = (55, 48, 163)
INDIGO_SOFT = (238, 242, 255)
GREEN = (5, 150, 105)
GREEN_SOFT = (236, 253, 245)
RED = (220, 38, 38)
RED_SOFT = (254, 242, 242)
AMBER = (180, 83, 9)
AMBER_SOFT = (255, 251, 235)
DARK = (11, 16, 32)
DARK_2 = (17, 28, 58)
WHITE = (255, 255, 255)


def font(size: int, bold: bool = False, mono: bool = False) -> ImageFont.FreeTypeFont:
    if mono:
        path = MONO_BOLD if bold else MONO_REG
    else:
        path = SANS_BOLD if bold else SANS_REG
    return ImageFont.truetype(str(path), size)


def wrap(draw: ImageDraw.ImageDraw, text: str, fnt: ImageFont.FreeTypeFont, max_w: int):
    words = text.split()
    lines, cur = [], ""
    for word in words:
        nxt = f"{cur} {word}".strip()
        if draw.textlength(nxt, font=fnt) <= max_w or not cur:
            cur = nxt
        else:
            lines.append(cur)
            cur = word
    if cur:
        lines.append(cur)
    return lines


def draw_wrapped(draw, text, fnt, fill, x, y, max_w, line_gap=8, draw_obj=True):
    lines = wrap(draw, text, fnt, max_w)
    line_h = fnt.size + line_gap
    for i, line in enumerate(lines):
        draw.text((x, y + i * line_h), line, font=fnt, fill=fill)
    return y + len(lines) * line_h


def gradient_bg(top_color, bottom_color):
    img = Image.new("RGB", (W, H), top_color)
    px = img.load()
    for y in range(H):
        t = y / (H - 1)
        c = tuple(int(top_color[i] + (bottom_color[i] - top_color[i]) * t) for i in range(3))
        for x in range(W):
            px[x, y] = c
    return img.convert("RGBA")


def add_glows(img, blobs):
    glow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    for cx, cy, radius, color in blobs:
        gd.ellipse((cx - radius, cy - radius, cx + radius, cy + radius), fill=color)
    glow = glow.filter(ImageFilter.GaussianBlur(110))
    return Image.alpha_composite(img, glow)


def light_bg():
    img = Image.new("RGBA", (W, H), BG + (255,))
    img = add_glows(img, [(1180, -80, 320, (79, 70, 229, 26)), (-80, 760, 300, (14, 165, 233, 18))])
    return img


def rounded_panel(base, box, radius=18, fill=CARD, outline=BORDER, shadow=True, shadow_alpha=32):
    x0, y0, x1, y1 = box
    if shadow:
        sh = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        sd = ImageDraw.Draw(sh)
        sd.rounded_rectangle((x0, y0 + 8, x1, y1 + 8), radius=radius, fill=(15, 23, 42, shadow_alpha))
        sh = sh.filter(ImageFilter.GaussianBlur(14))
        base = Image.alpha_composite(base, sh)
    panel = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    pd = ImageDraw.Draw(panel)
    pd.rounded_rectangle(box, radius=radius, fill=fill + (255,), outline=outline + (255,) if outline else None, width=1)
    return Image.alpha_composite(base, panel)


def draw_logo(draw: ImageDraw.ImageDraw, x, y, size, label="P", radius=None, fill=INDIGO):
    radius = radius if radius is not None else int(size * 0.26)
    draw.rounded_rectangle((x, y, x + size, y + size), radius=radius, fill=fill)
    f = font(int(size * 0.62), bold=True)
    draw.text((x + size / 2, y + size / 2 - size * 0.02), label, font=f, fill=WHITE, anchor="mm")


def pill(base, draw, x, y, text, bg, fg, fnt, pad_x=14, pad_y=7, outline=None):
    tw = draw.textlength(text, font=fnt)
    box = (x, y, x + tw + pad_x * 2, y + fnt.size + pad_y * 2)
    draw.rounded_rectangle(box, radius=999, fill=bg, outline=outline, width=1)
    draw.text((x + pad_x, y + pad_y - 1), text, font=fnt, fill=fg)
    return box[2]


def check_icon(draw, cx, cy, r=11, color=GREEN):
    draw.ellipse((cx - r, cy - r, cx + r, cy + r), fill=color)
    draw.line([(cx - r * 0.45, cy), (cx - r * 0.12, cy + r * 0.36), (cx + r * 0.5, cy - r * 0.38)], fill=WHITE, width=max(2, int(r * 0.28)), joint="curve")


def x_icon(draw, cx, cy, r=11, color=RED):
    draw.ellipse((cx - r, cy - r, cx + r, cy + r), fill=color)
    d = r * 0.38
    draw.line((cx - d, cy - d, cx + d, cy + d), fill=WHITE, width=max(2, int(r * 0.28)))
    draw.line((cx - d, cy + d, cx + d, cy - d), fill=WHITE, width=max(2, int(r * 0.28)))


def paste_fit(src_path, box_w, box_h):
    im = Image.open(src_path).convert("RGB")
    scale = min(box_w / im.width, box_h / im.height)
    return im.resize((int(im.width * scale), int(im.height * scale)), Image.Resampling.LANCZOS)


def rounded_image(im, radius=14):
    mask = Image.new("L", im.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, im.width - 1, im.height - 1), radius=radius, fill=255)
    out = Image.new("RGBA", im.size, (0, 0, 0, 0))
    out.paste(im.convert("RGBA"), (0, 0), mask)
    return out


def save_slide(img, name):
    path = BUILD / "slides" / f"{name}.png"
    img.convert("RGB").save(path, "PNG")
    return path


# ---------------------------------------------------------------- slides

def slide_title():
    img = gradient_bg(DARK, DARK_2)
    img = add_glows(img, [(980, 180, 300, (79, 70, 229, 120)), (180, 640, 280, (14, 116, 144, 70))])
    d = ImageDraw.Draw(img)
    draw_logo(d, 92, 172, 92, "P")
    d.text((208, 176), "ProofLoop", font=font(68, bold=True), fill=WHITE)
    d.text((210, 262), "Done is a claim, video is proof.", font=font(36), fill=(199, 210, 254))
    x = 92
    for label, bg, fg in [
        ("Step Code plugin", (30, 41, 59), (226, 232, 240)),
        ("Step 5 video judge", (49, 46, 129), (224, 231, 255)),
        ("Adversarial browser proof", (17, 94, 89), (204, 251, 241)),
    ]:
        x = pill(img, d, x, 356, label, bg, fg, font(20), pad_x=16, pad_y=9, outline=(51, 65, 85)) + 14
    d.text((94, 468), "ProofLoop records a real browser walkthrough, gets independent Step 5 verdicts", font=font(25), fill=(148, 163, 184))
    d.text((94, 504), "with timestamps, sends failures back as a fix instruction, and re-records.", font=font(25), fill=(148, 163, 184))
    d.line((94, 606, 1186, 606), fill=(51, 65, 85), width=1)
    d.text((94, 632), "Built by Kaiser0733  ·  StepUp Hackathon  ·  Real run pl-myb7w7bi-zv4q5", font=font(20), fill=(100, 116, 139))
    return save_slide(img, "01-title")


def slide_claim():
    img = light_bg()
    d = ImageDraw.Draw(img)
    d.text((72, 54), "THE CLAIM", font=font(19, bold=True), fill=INDIGO)
    d.text((72, 86), "An agent says: \u201cLogin is fixed and verified end-to-end.\u201d", font=font(42, bold=True), fill=INK)
    d.text((72, 144), "Ledgerly expense app  ·  original request + agent done message", font=font(21), fill=MUTED)

    left = rounded_panel(img, (72, 202, 604, 602), radius=18)
    right = rounded_panel(img, (628, 202, 1208, 602), radius=18)
    img = Image.alpha_composite(Image.alpha_composite(img, left), right)
    d = ImageDraw.Draw(img)

    d.text((104, 232), "ORIGINAL REQUEST", font=font(16, bold=True), fill=MUTED)
    items = [
        "Valid credentials land on /dashboard",
        "Dashboard shows \u201cWelcome back, Demo User\u201d and $4,250.00",
        "Refresh keeps the signed-in session active",
        "Invalid and empty input show the right inline errors",
        "Sign out returns to /login; phone viewport has no overflow",
    ]
    y = 274
    for it in items:
        d.ellipse((108, y + 7, 120, y + 19), fill=INDIGO)
        y = draw_wrapped(d, it, font(22), INK, 138, y, 430, line_gap=4) + 14

    d.text((660, 232), "AGENT'S DONE MESSAGE", font=font(16, bold=True), fill=MUTED)
    d.text((660, 270), "Done! Login is fixed and verified end-to-end.", font=font(25, bold=True), fill=INK)
    claims = [
        "Valid demo credentials now sign in and land on /dashboard.",
        "Dashboard shows \u201cWelcome back, Demo User\u201d and $4,250.00.",
        "Refreshing keeps the session active.",
        "Empty form shows inline errors without a request.",
        "Sign out returns to /login and stays signed out.",
        "390px viewport has no horizontal scrolling.",
    ]
    y = 330
    for it in claims:
        check_icon(d, 674, y + 11, 9, GREEN)
        y = draw_wrapped(d, it, font(19), INK, 750, y, 420, line_gap=3) + 11
    d.text((660, 574), "\u2026 7 atomic claims  ·  zero evidence yet", font=font(17), fill=MUTED)

    d.rounded_rectangle((72, 626, 1208, 684), radius=14, fill=INK)
    d.text((100, 641), "A diff is not proof. ProofLoop opens the app in a real browser and makes the claim prove itself on video.", font=font(20), fill=(226, 232, 240))
    return save_slide(img, "02-claim")


def slide_fail(data):
    img = light_bg()
    d = ImageDraw.Draw(img)
    d.text((72, 48), "ATTEMPT 1  ·  BROKEN APP", font=font(19, bold=True), fill=RED)
    d.text((72, 80), "The lie is caught on video.", font=font(44, bold=True), fill=INK)

    shot = paste_fit(ROOT / "runs/demo/attempt-1/screenshots/04-after-valid-login.jpg", 630, 368)
    shot_rgba = rounded_image(shot, 12)
    img.paste(shot_rgba, (72, 158), shot_rgba)
    d = ImageDraw.Draw(img)
    d.rounded_rectangle((72, 158, 72 + shot.width, 158 + shot.height), radius=12, outline=(248, 113, 113), width=2)
    pill(img, d, 88, 174, "00:07 · red toast", RED, WHITE, font(16, bold=True), pad_x=10, pad_y=5)
    d = ImageDraw.Draw(img)
    d.text((72, 540), "POST /api/login returns HTTP 200 without the token;", font=font(18), fill=MUTED)
    d.text((72, 566), "app.js:121 throws \u201cCannot read properties of undefined (reading 'split')\u201d.", font=font(18), fill=MUTED)
    d.text((72, 604), "URL stays /login \u2014 the claimed dashboard is never reached.", font=font(18, bold=True), fill=RED)

    # Right verdict panel
    img = rounded_panel(img, (720, 142, 1216, 642), radius=18)
    d = ImageDraw.Draw(img)
    pill(img, d, 748, 168, "FAIL", RED_SOFT, RED, font(18, bold=True), pad_x=14, pad_y=6, outline=(254, 202, 202))
    d = ImageDraw.Draw(img)
    d.text((844, 172), "agent_claim_contradicted: yes", font=font(16), fill=RED)
    d.text((748, 222), "Step 5 per-claim verdict", font=font(25, bold=True), fill=INK)
    rows = [
        ("C1", "fail", "00:06, 00:07, 00:15, 00:16, 00:19, 00:20", RED, RED_SOFT),
        ("C2", "fail", "00:07, 00:16, 00:20", RED, RED_SOFT),
        ("C3", "fail", "00:08, 00:09, 00:16, 00:17", RED, RED_SOFT),
        ("C6", "unverified", "00:09", AMBER, AMBER_SOFT),
        ("C4", "pass", "00:04", GREEN, GREEN_SOFT),
        ("C5", "pass", "00:01, 00:02", GREEN, GREEN_SOFT),
        ("C7", "pass", "00:17, 00:18, 00:19", GREEN, GREEN_SOFT),
    ]
    y = 270
    for cid, verdict, stamps, fg, bg in rows:
        d.rounded_rectangle((748, y, 1188, y + 38), radius=9, fill=bg)
        d.text((762, y + 9), cid, font=font(18, bold=True), fill=INK)
        d.text((796, y + 10), verdict.upper(), font=font(13, bold=True), fill=fg)
        d.text((1178, y + 11), stamps, font=font(13), fill=MUTED, anchor="ra")
        y += 45
    d.text((748, 596), "3 pass  ·  3 fail  ·  1 unverified", font=font(18, bold=True), fill=INK)

    d.text((72, 666), "Real Step 5 verdict  ·  runs/demo/attempt-1/verdict.json  ·  not a mock", font=font(17), fill=MUTED)
    return save_slide(img, "03-fail")


def slide_fix():
    img = light_bg()
    d = ImageDraw.Draw(img)
    d.text((72, 50), "THE FIX LOOP", font=font(19, bold=True), fill=INDIGO)
    d.text((72, 82), "FAIL \u2192 precise fix instruction \u2192 re-record", font=font(42, bold=True), fill=INK)
    d.text((72, 140), "The verdict goes back to the coding agent with observed evidence, not a vague bug report.", font=font(21), fill=MUTED)

    cards = [
        (72, "1", "FAIL + evidence", "Per-claim verdict with video timestamps, observed UI, console and network evidence.", RED, RED_SOFT),
        (486, "2", "fix-instruction.md", "Names failed/unverified claims, root cause and required fix. Passed claims listed as do-not-regress.", INDIGO, INDIGO_SOFT),
        (900, "3", "fix + re-verify", "Coding agent fixes the app, ProofLoop re-runs the identical scenario. Max 3 verification attempts.", GREEN, GREEN_SOFT),
    ]
    for x, num, title, body, fg, soft in cards:
        img = rounded_panel(img, (x, 210, x + 308, 446), radius=16)
        d = ImageDraw.Draw(img)
        d.rounded_rectangle((x + 24, 234, x + 64, 274), radius=12, fill=soft)
        d.text((x + 44, 254), num, font=font(22, bold=True), fill=fg, anchor="mm")
        d.text((x + 24, 294), title, font=font(23, bold=True), fill=INK)
        draw_wrapped(d, body, font(18), MUTED, x + 24, 334, 258, line_gap=5)
    d = ImageDraw.Draw(img)
    for x in (420, 834):
        d.text((x, 314), "\u2192", font=font(38, bold=True), fill=(148, 163, 184))

    # Fix instruction excerpt
    img = rounded_panel(img, (72, 486, 1208, 626), radius=16, fill=INK, outline=None)
    d = ImageDraw.Draw(img)
    d.text((100, 510), "FIX INSTRUCTION  ·  C1 \u2014 FAIL  ·  video 00:06\u201300:20", font=font(16, bold=True), fill=(165, 180, 252))
    draw_wrapped(
        d,
        "Required fix: repair the login success handler so a successful /api/login response persists the session and navigates to /dashboard; verify the dashboard renders without the error toast or console exception.",
        font(20),
        (226, 232, 240),
        100,
        544,
        1080,
        line_gap=6,
    )
    d.text((72, 656), "In the demo: node demo/apply-fix.js  \u2192  exit 0  \u2192  1 fix loop used  \u2192  attempt 2 passes 7/7.", font=font(19), fill=INK)
    return save_slide(img, "04-fix")


def slide_mobile(data):
    img = light_bg()
    d = ImageDraw.Draw(img)
    d.text((72, 46), "ADVERSARIAL WALKTHROUGH", font=font(19, bold=True), fill=INDIGO)
    d.text((72, 78), "Walked like a real user, not just a happy path.", font=font(40, bold=True), fill=INK)
    d.text((72, 142), "Empty + wrong input, refresh, sign out, browser Back, mid-form refresh, second login, 390px phone.", font=font(19), fill=MUTED)

    # Phone frame on the right with the complete real mobile screenshot
    phone = paste_fit(ROOT / "runs/demo/attempt-2/screenshots/15-mobile-dashboard.jpg", 228, 450)
    img = rounded_panel(img, (936, 202, 1208, 692), radius=30, fill=INK, outline=None, shadow_alpha=40)
    px = 936 + (272 - phone.width) // 2
    phone_rgba = rounded_image(phone, 18)
    img.paste(phone_rgba, (px, 222), phone_rgba)
    d = ImageDraw.Draw(img)
    pill(img, d, 950, 162, "390 × 844 phone viewport", INDIGO, WHITE, font(15, bold=True), pad_x=10, pad_y=5)
    d = ImageDraw.Draw(img)

    start_x = 72
    rows = [
        ("Valid login lands on /dashboard", "00:07–00:08"),
        ("Dashboard shows “Welcome back, Demo User” + $4,250.00", "00:08"),
        ("Refresh keeps the session active", "00:09"),
        ("Invalid credentials show “Invalid email or password.”", "00:05"),
        ("Empty form shows inline errors, no network call", "00:01–00:02"),
        ("Sign out returns to /login; refresh stays signed out", "00:10"),
        ("390px phone viewport: no horizontal overflow, form usable", "00:22–00:24"),
    ]
    y = 218
    for text, ts in rows:
        check_icon(d, start_x + 14, y + 12, 11, GREEN)
        d.text((start_x + 38, y), text, font=font(20), fill=INK)
        d.text((900, y + 2), ts, font=font(16), fill=MUTED, anchor="ra")
        y += 55
        d.line((start_x + 38, y - 14, 908, y - 14), fill=(226, 232, 240), width=1)

    d.rounded_rectangle((start_x, 624, 908, 682), radius=12, fill=GREEN_SOFT)
    d.text((start_x + 20, 642), "Deterministic check: no-horizontal-overflow  ·  scrollWidth 390 / innerWidth 390", font=font(17, bold=True), fill=GREEN)
    return save_slide(img, "05-mobile")


def slide_receipt(data):
    img = light_bg()
    d = ImageDraw.Draw(img)
    d.text((72, 48), "SHAREABLE RECEIPT", font=font(19, bold=True), fill=INDIGO)
    d.text((72, 80), "Every claim, timestamp and artifact on one static page.", font=font(38, bold=True), fill=INK)

    # Browser frame with actual receipt screenshot
    img = rounded_panel(img, (72, 158, 748, 610), radius=16, outline=BORDER)
    d = ImageDraw.Draw(img)
    d.rounded_rectangle((72, 158, 748, 194), radius=16, fill=(241, 245, 249))
    for i, c in enumerate([(248, 113, 113), (251, 191, 36), (52, 211, 153)]):
        d.ellipse((90 + i * 20, 171, 100 + i * 20, 181), fill=c)
    d.text((390, 168), "runs/demo/final-receipt/index.html", font=font(14), fill=MUTED, anchor="ma")
    receipt = paste_fit(ROOT / "runs/receipt-check.png", 654, 400)
    crop = receipt.crop((0, 0, receipt.width, min(receipt.height, 396)))
    img.paste(rounded_image(crop, 8), (83, 204), rounded_image(crop, 8))
    d = ImageDraw.Draw(img)

    # Right features
    feats = [
        ("Playable MP4", "Clickable MM:SS chips seek the recording."),
        ("Per-claim verdicts", "PASS / FAIL / unverified with observed evidence."),
        ("Fix instructions", "Written on failure, attached to the attempt."),
        ("Raw evidence", "Console, network, screenshots, verdict JSON."),
        ("Self-contained", "Static HTML + relative assets, easy to share."),
    ]
    y = 164
    for title, body in feats:
        check_icon(d, 786, y + 12, 10, INDIGO)
        d.text((810, y), title, font=font(21, bold=True), fill=INK)
        d.text((810, y + 26), body, font=font(17), fill=MUTED)
        y += 78

    run = data["run"]
    d.rounded_rectangle((72, 640, 1208, 686), radius=12, fill=INK)
    usage = data["usage"]["totals"]
    msg = (
        f"Final receipt from real run {run['runId']}  \u00b7  "
        f"{run['finalAttempt']} attempts  \u00b7  {run['fixLoopsUsed']} fix loop  \u00b7  "
        f"{usage['step5Calls']} Step 5 calls / {usage['total_tokens']:,} tokens"
    )
    d.text((100, 653), msg, font=font(17), fill=(226, 232, 240))
    return save_slide(img, "06-receipt")


def slide_install():
    img = light_bg()
    d = ImageDraw.Draw(img)
    d.text((72, 52), "INSTALL + USE", font=font(19, bold=True), fill=INDIGO)
    d.text((72, 84), "Point it at your own web app.", font=font(44, bold=True), fill=INK)
    d.text((72, 144), "Step Code plugin + runnable CLI  ·  tested on Step Code CLI 0.3.1 from GitHub", font=font(21), fill=MUTED)

    img = rounded_panel(img, (72, 214, 608, 600), radius=18, fill=INK, outline=None)
    d = ImageDraw.Draw(img)
    d.text((104, 242), "STEP CODE PLUGIN", font=font(16, bold=True), fill=(165, 180, 252))
    cmds = [
        ("/plugin marketplace add", (226, 232, 240)),
        ("  Kaiser0733/proofloop", (165, 180, 252)),
        ("/plugin install proofloop", (226, 232, 240)),
        ("/proof", (134, 239, 172)),
    ]
    y = 282
    for cmd, color in cmds:
        d.text((104, y), cmd, font=font(20, mono=True), fill=color)
        y += 42
    d.line((104, 462, 576, 462), fill=(51, 65, 85), width=1)
    draw_wrapped(d, "The skill drives claims → adversarial scenario → real Step 5 judge → fix loop (max 3 attempts) → receipt.", font(18), (148, 163, 184), 104, 484, 470, line_gap=6)

    img = rounded_panel(img, (640, 214, 1208, 600), radius=18, fill=INK, outline=None)
    d = ImageDraw.Draw(img)
    d.text((672, 242), "CLI / REPRODUCIBLE DEMO", font=font(16, bold=True), fill=(165, 180, 252))
    lines = [
        ("export STEP_API_KEY=...", (134, 239, 172)),
        ("git clone https://github.com/", (226, 232, 240)),
        ("  Kaiser0733/proofloop", (226, 232, 240)),
        ("npm install", (226, 232, 240)),
        ("npm run demo", (134, 239, 172)),
    ]
    y = 288
    for line, color in lines:
        d.text((672, y), line, font=font(19, mono=True), fill=color)
        y += 46
    d.line((672, 534, 1176, 534), fill=(51, 65, 85), width=1)
    draw_wrapped(d, "Users supply their own STEP_API_KEY; no key is ever hardcoded or committed.", font(17), (148, 163, 184), 672, 552, 500, line_gap=5)

    d.text((72, 638), "github.com/Kaiser0733/proofloop  \u00b7  MIT License  \u00b7  web apps only (v1)", font=font(22, bold=True), fill=INK)
    return save_slide(img, "07-install")


def slide_close():
    img = gradient_bg(DARK, DARK_2)
    img = add_glows(img, [(940, 520, 320, (79, 70, 229, 110)), (240, 140, 260, (14, 116, 144, 60))])
    d = ImageDraw.Draw(img)
    draw_logo(d, 92, 154, 84, "P")
    d.text((200, 156), "ProofLoop", font=font(64, bold=True), fill=WHITE)
    d.text((202, 238), "Done is a claim, video is proof.", font=font(36), fill=(199, 210, 254))
    d.text((94, 342), "Step Code plugin  \u00b7  Step 5 per-claim video verdicts  \u00b7  fix loop  \u00b7  shareable receipt", font=font(23), fill=(148, 163, 184))
    d.text((94, 430), "github.com/Kaiser0733/proofloop", font=font(34, bold=True), fill=(165, 180, 252))
    d.text((94, 500), "Real proof artifacts committed in runs/demo/  ·  real Step 5 run pl-myb7w7bi-zv4q5", font=font(19), fill=(100, 116, 139))
    d.line((94, 606, 1186, 606), fill=(51, 65, 85), width=1)
    d.text((94, 632), "Built by Kaiser0733  ·  StepUp Hackathon  ·  MIT License", font=font(20), fill=(100, 116, 139))
    return save_slide(img, "08-close")


# ---------------------------------------------------------------- clip banners

def make_banner(path, left, right, accent):
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    top = H - 58
    d.rectangle((0, top, W, H), fill=(11, 16, 32, 235))
    d.ellipse((24, top + 21, 40, top + 37), fill=accent)
    d.text((52, top + 16), left, font=font(23, bold=True), fill=WHITE)
    tw = d.textlength(right, font=font(18, bold=True))
    d.rounded_rectangle((W - tw - 48, top + 11, W - 18, top + 47), radius=9, fill=accent)
    d.text((W - tw - 33, top + 18), right, font=font(18, bold=True), fill=WHITE)
    img.save(path, "PNG")


# ---------------------------------------------------------------- encode

def run(cmd, **kw):
    print("+", " ".join(str(c) for c in cmd))
    subprocess.run(cmd, check=True, **kw)


def encode_slide(img_path, dur, out):
    run([
        "ffmpeg", "-y", "-v", "error",
        "-loop", "1", "-framerate", str(FPS), "-t", f"{dur:.3f}", "-i", str(img_path),
        "-vf", f"scale={W}:{H},fps={FPS},format=yuv420p,fade=t=in:st=0:d=0.35,fade=t=out:st={dur - 0.35:.3f}:d=0.35",
        "-t", f"{dur:.3f}", "-r", str(FPS),
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-pix_fmt", "yuv420p",
        str(out),
    ])


def encode_clip(src, start, dur, banner, out):
    run([
        "ffmpeg", "-y", "-v", "error",
        "-ss", f"{start:.3f}", "-t", f"{dur:.3f}", "-i", str(src),
        "-loop", "1", "-framerate", str(FPS), "-t", f"{dur:.3f}", "-i", str(banner),
        "-filter_complex",
        f"[0:v]scale={W}:{H},fps={FPS},format=rgba[base];"
        f"[base][1:v]overlay=0:0:format=auto,"
        f"fade=t=in:st=0:d=0.25,fade=t=out:st={dur - 0.25:.3f}:d=0.25,format=yuv420p[v]",
        "-map", "[v]", "-t", f"{dur:.3f}", "-r", str(FPS),
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-pix_fmt", "yuv420p",
        str(out),
    ])


def main() -> int:
    for sub in ("slides", "segments"):
        (BUILD / sub).mkdir(parents=True, exist_ok=True)
    data = {
        "run": json.loads((ROOT / "runs/demo/run.json").read_text()),
        "usage": json.loads((ROOT / "runs/demo/usage.json").read_text()),
    }

    slides = {
        "title": slide_title(),
        "claim": slide_claim(),
        "fail": slide_fail(data),
        "fix": slide_fix(),
        "mobile": slide_mobile(data),
        "receipt": slide_receipt(data),
        "install": slide_install(),
        "close": slide_close(),
    }

    banner1 = BUILD / "segments" / "banner1.png"
    make_banner(banner1, "ATTEMPT 1  \u00b7  Broken app \u2014 claim contradicted on video", "STEP 5: FAIL", RED)
    banner2 = BUILD / "segments" / "banner2.png"
    make_banner(banner2, "ATTEMPT 2  \u00b7  Fixed app \u2014 sign-in, dashboard, sign out", "STEP 5: PASS", GREEN)

    # 60.0 s total timeline
    timeline = [
        ("slide", slides["title"], 5.0),
        ("slide", slides["claim"], 5.5),
        ("clip", (ROOT / "runs/demo/attempt-1/video.mp4", 4.5, 8.0, banner1), 8.0),
        ("slide", slides["fail"], 6.5),
        ("slide", slides["fix"], 5.0),
        ("clip", (ROOT / "runs/demo/attempt-2/video.mp4", 5.0, 5.0, banner2), 5.0),
        ("slide", slides["mobile"], 5.0),
        ("slide", slides["receipt"], 9.0),
        ("slide", slides["install"], 5.0),
        ("slide", slides["close"], 6.0),
    ]
    assert abs(sum(seg[2] for seg in timeline) - 60.0) < 1e-9

    seg_files = []
    for idx, (kind, payload, dur) in enumerate(timeline, 1):
        out = BUILD / "segments" / f"seg-{idx:02d}.mp4"
        if kind == "slide":
            encode_slide(payload, dur, out)
        else:
            src, start, clip_dur, banner = payload
            assert abs(clip_dur - dur) < 1e-9
            encode_clip(src, start, clip_dur, banner, out)
        seg_files.append(out)
        print(f"segment {idx:02d}: {kind} {dur:.2f}s -> {out.name}")

    concat_list = BUILD / "segments" / "concat.txt"
    concat_list.write_text("".join(f"file '{p.name}'\n" for p in seg_files))

    OUT.parent.mkdir(parents=True, exist_ok=True)
    run([
        "ffmpeg", "-y", "-v", "error",
        "-f", "concat", "-safe", "0", "-i", str(concat_list),
        "-f", "lavfi", "-t", "60", "-i", "anullsrc=channel_layout=stereo:sample_rate=48000",
        "-map", "0:v", "-map", "1:a",
        "-c:v", "copy", "-c:a", "aac", "-b:a", "96k",
        "-movflags", "+faststart", "-shortest",
        str(OUT),
    ])
    print(f"built {OUT} ({OUT.stat().st_size} bytes)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
