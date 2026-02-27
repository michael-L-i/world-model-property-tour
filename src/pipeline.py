"""Pipeline orchestrator: image → structured data → 3D model."""

import json
from pathlib import Path

from .extract_floorplan import extract_floorplan
from .generate_3d import generate_3d
from .schema import FloorPlan


def run_pipeline(
    image_path: str | Path,
    output_glb: str | Path,
    output_json: str | Path | None = None,
    px_per_ft: float | None = None,
) -> Path:
    """Run the full floor plan → 3D model pipeline.

    Args:
        image_path: Path to the floor plan image.
        output_glb: Path for the output .glb file.
        output_json: Optional path to save intermediate JSON for debugging.

    Returns:
        Path to the generated .glb file.
    """
    image_path = Path(image_path)
    output_glb = Path(output_glb)

    if output_json is None:
        output_json = output_glb.with_suffix(".json")
    output_json = Path(output_json)

    # Phase 1: Extract geometry from image using OpenCV
    print(f"Phase 1: Tracing walls in {image_path.name}...")
    floor_plan = extract_floorplan(image_path, px_per_ft=px_per_ft)

    # Save intermediate JSON
    output_json.parent.mkdir(parents=True, exist_ok=True)
    with open(output_json, "w") as f:
        json.dump(floor_plan.model_dump(), f, indent=2)
    print(f"  Saved intermediate JSON to {output_json}")

    # Phase 2: Generate 3D model
    print(f"Phase 2: Generating 3D model...")
    result_path = generate_3d(floor_plan, output_glb)

    print(f"Pipeline complete!")
    return result_path
