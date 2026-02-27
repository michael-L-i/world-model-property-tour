"""CLI entry point for floor plan to 3D model conversion."""

import argparse
import sys
from pathlib import Path

from dotenv import load_dotenv
load_dotenv()

from src.pipeline import run_pipeline


def _find_default_image() -> Path | None:
    """Return the first image found in floorplan_images/."""
    images_dir = Path("floorplan_images")
    for ext in ("*.png", "*.jpg", "*.jpeg", "*.PNG", "*.JPG", "*.JPEG"):
        found = sorted(images_dir.glob(ext))
        if found:
            return found[0]
    return None


def main():
    parser = argparse.ArgumentParser(
        description="Convert a 2D floor plan image to a 3D GLB model."
    )
    parser.add_argument(
        "image",
        type=str,
        nargs="?",
        default=None,
        help="Path to the floor plan image (PNG or JPEG). Defaults to first image in floorplan_images/.",
    )
    parser.add_argument(
        "-o", "--output",
        type=str,
        default="output/apartment.glb",
        help="Output path for the .glb file (default: output/apartment.glb).",
    )
    parser.add_argument(
        "--json",
        type=str,
        default=None,
        help="Output path for intermediate JSON (default: same as GLB with .json extension).",
    )
    parser.add_argument(
        "--scale",
        type=float,
        default=None,
        metavar="PX_PER_FT",
        help="Pixels per foot. Default: image_width / 50. Increase for larger buildings.",
    )
    args = parser.parse_args()

    if args.image is None:
        image_path = _find_default_image()
        if image_path is None:
            print("Error: No image provided and none found in floorplan_images/", file=sys.stderr)
            sys.exit(1)
        print(f"Using image: {image_path}")
    else:
        image_path = Path(args.image)
        if not image_path.exists():
            print(f"Error: Image not found: {image_path}", file=sys.stderr)
            sys.exit(1)

    run_pipeline(image_path, args.output, args.json, px_per_ft=args.scale)


if __name__ == "__main__":
    main()
