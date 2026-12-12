#!/usr/bin/env python3
"""Build the dragon sprite sheet for 雾隐青山 from an animated GIF.

The source GIF has an "AI生成" badge burned into its top-left corner together with an
opaque halo around it, and its dragon faces right. This script
  1. drops the left 140 px (the badge and its halo live entirely in that strip),
  2. fades the dragon's rear out toward the new left edge (from x=330 down to x=20), so the body
     dissolves into the clouds behind the head instead of ending on a line or showing loose wisps,
  3. mirrors every frame so the dragon faces left, which is the orientation
     themes/bamboo-rain/scene.js expects for creatures that fly to the right,
  4. samples the first half of the motion and plays it forwards then backwards, so the loop
     is seamless and the snout never reaches the right edge of the source frames,
  5. packs the frames row by row into one WebP.

Usage:
  python3 themes/mist-mountains/tools/build-dragon-sheet.py <source.gif> [out.webp]
Requires Pillow with WebP support.
"""
import sys
from pathlib import Path

from PIL import Image, ImageChops

# The dragon glides forward for about 45 source frames, then the GIF jumps it back. Play that
# glide forwards and backwards instead: 12 steps forward (every 4th frame) and 10 back.
FORWARD = list(range(0, 45, 4))
KEEP = FORWARD + FORWARD[-2:0:-1]
FRAMES = len(KEEP)   # 22 frames at 150 ms -> a 3.3 s loop
COLUMNS = 6
FRAME_W, FRAME_H = 800, 526
CROP_LEFT = 140
FADE_FROM, FADE_TO = 330, 20   # opaque beyond this many px, fully clear at this many px

ROWS = -(-FRAMES // COLUMNS)
OUT = Path(__file__).resolve().parent.parent / "assets" / "dragon-sheet.webp"


def main(source: str, out: Path) -> None:
    gif = Image.open(source)
    total = getattr(gif, "n_frames", 1)
    assert total >= FORWARD[-1] + 1, f"source has only {total} frames"
    sheet = Image.new("RGBA", (COLUMNS * FRAME_W, ROWS * FRAME_H))
    for slot, index in enumerate(KEEP):
        gif.seek(index)
        frame = gif.convert("RGBA").crop((CROP_LEFT, 0, gif.width, gif.height))
        frame = frame.resize((FRAME_W, FRAME_H), Image.LANCZOS)
        # Feather the cut edge before mirroring (after mirroring it is the right edge).
        alpha = frame.getchannel("A")
        row = Image.new("L", (FRAME_W, 1))
        for x in range(FRAME_W):
            t = min(1.0, max(0.0, (x / FRAME_W * (gif.width - CROP_LEFT) - FADE_TO) / (FADE_FROM - FADE_TO)))
            row.putpixel((x, 0), round(255 * t * t * (3 - 2 * t)))
        frame.putalpha(ImageChops.multiply(alpha, row.resize(alpha.size)))
        frame = frame.transpose(Image.FLIP_LEFT_RIGHT)
        sheet.paste(frame, ((slot % COLUMNS) * FRAME_W, (slot // COLUMNS) * FRAME_H))
    out.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(out, "WEBP", quality=90, method=6, alpha_quality=100)
    print(f"{out}: {FRAMES} frames from {total}, {COLUMNS}x{ROWS} grid of {FRAME_W}x{FRAME_H}, {out.stat().st_size} bytes")


if __name__ == "__main__":
    main(sys.argv[1], Path(sys.argv[2]) if len(sys.argv) > 2 else OUT)
