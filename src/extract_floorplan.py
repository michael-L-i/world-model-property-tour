"""Extract wall geometry from a floor plan image using OpenCV contour detection.

How it works:
  1. Grayscale + Otsu threshold → dark walls become white blobs
  2. Morphological open (erode then dilate) → removes anything thinner than
     ~0.2 ft (furniture outlines, dimension lines, text) while bold walls survive
  3. Morphological close → seals small gaps within wall regions
  4. cv2.findContours → traces the boundary of each surviving wall blob
  5. cv2.approxPolyDP (Douglas-Peucker) → simplifies pixel-jagged edges into
     clean polygon vertices
  6. Outer wall mass contour filled + eroded → floor polygon
  7. All contour edges → WallSegments (each edge becomes a wall line)
"""

from pathlib import Path

import cv2
import numpy as np

from .schema import FloorPlan, Point2D, Room, WallSegment


def extract_floorplan(
    image_path: str | Path,
    px_per_ft: float | None = None,
) -> FloorPlan:
    """Extract floor plan geometry from a floor plan image using OpenCV.

    Args:
        image_path: Path to the floor plan image (PNG, JPG, etc.).
        px_per_ft: Pixels per foot. If None, assumes the image width spans ~50 ft.
                   Override with --scale if your floor plan is larger/smaller.

    Returns:
        FloorPlan with a floor polygon and wall segments in feet coordinates.
    """
    image_path = Path(image_path)
    img = cv2.imread(str(image_path))
    if img is None:
        raise ValueError(f"Could not load image: {image_path}")

    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    img_h, img_w = gray.shape

    # Scale: assume image width represents ~50 ft by default
    if px_per_ft is None:
        px_per_ft = img_w / 50.0

    # ── Step 1: Isolate bold wall regions ────────────────────────────────────
    # Invert: dark walls (low pixel value) → white blobs (255)
    _, binary = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)

    # Morphological open: erode then dilate with a kernel ~0.2 ft wide.
    # Anything thinner than the kernel (furniture, text, thin lines) disappears.
    # Bold walls (typically 0.4–0.8 ft thick) survive.
    k = max(3, int(px_per_ft * 0.2))
    kernel = np.ones((k, k), np.uint8)
    walls_mask = cv2.morphologyEx(binary, cv2.MORPH_OPEN, kernel)

    # Close small gaps within wall regions (e.g. door frame cutouts)
    walls_mask = cv2.morphologyEx(walls_mask, cv2.MORPH_CLOSE, kernel)

    # ── Step 2: Floor polygon ─────────────────────────────────────────────────
    # Find the outer boundary of the entire wall mass → building outline.
    outer_contours, _ = cv2.findContours(
        walls_mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE
    )
    if not outer_contours:
        raise ValueError(
            "No wall regions detected. Try adjusting --scale (px_per_ft)."
        )

    outer_wall = max(outer_contours, key=cv2.contourArea)

    # Fill the outer wall contour to get the building footprint
    footprint = np.zeros_like(walls_mask)
    cv2.drawContours(footprint, [outer_wall], -1, 255, cv2.FILLED)

    # Erode the footprint to approximate the interior floor area
    # (shrink inward by ~half a wall thickness)
    floor_k = max(1, int(px_per_ft * 0.25))
    floor_kernel = np.ones((floor_k, floor_k), np.uint8)
    floor_area = cv2.erode(footprint, floor_kernel, iterations=2)

    floor_contours, _ = cv2.findContours(
        floor_area, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE
    )
    floor_contour = max(floor_contours, key=cv2.contourArea)

    # Simplify: 0.4 ft tolerance (removes pixel-level jaggedness)
    epsilon = px_per_ft * 0.4
    floor_simple = cv2.approxPolyDP(floor_contour, epsilon, closed=True)
    floor_polygon = [
        Point2D(
            x=float(pt[0][0]) / px_per_ft,
            y=float(img_h - pt[0][1]) / px_per_ft,  # flip Y: image→floor coords
        )
        for pt in floor_simple
    ]

    # ── Step 3: Wall segments from contour edges ──────────────────────────────
    # Each surviving wall blob's boundary edges become WallSegments.
    # Using RETR_CCOMP gives both outer and inner contours of each blob.
    all_contours, _ = cv2.findContours(
        walls_mask, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_SIMPLE
    )

    walls: list[WallSegment] = []
    min_area = (px_per_ft * 1.0) ** 2  # ignore blobs smaller than ~1 ft²

    for contour in all_contours:
        if cv2.contourArea(contour) < min_area:
            continue

        simple = cv2.approxPolyDP(contour, epsilon, closed=True)
        pts = [
            Point2D(
                x=float(pt[0][0]) / px_per_ft,
                y=float(img_h - pt[0][1]) / px_per_ft,
            )
            for pt in simple
        ]
        # Each consecutive pair of vertices is a wall segment
        for i in range(len(pts)):
            walls.append(WallSegment(start=pts[i], end=pts[(i + 1) % len(pts)]))

    rooms = [Room(name="Floor", room_type="living", polygon=floor_polygon)]

    print(
        f"  Detected {len(all_contours)} wall blobs → "
        f"{len(walls)} wall segments, "
        f"floor polygon has {len(floor_polygon)} vertices"
    )

    return FloorPlan(
        rooms=rooms,
        walls=walls,
        doors=[],
        image_width_px=img_w,
        image_height_px=img_h,
        scale_ft_per_px=1.0 / px_per_ft,
    )
