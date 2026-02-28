"""Generate a 3D GLB model from structured floor plan data."""

from pathlib import Path

import numpy as np
import trimesh
from shapely.geometry import LineString, Polygon, box
from shapely.ops import unary_union

from .constants import (
    FLOOR_COLOR,
    FLOOR_THICKNESS_FT,
    ROOM_COLORS,
    WALL_COLOR,
    WALL_HEIGHT_FT,
    WALL_THICKNESS_FT,
)
from .schema import DoorOpening, FloorPlan, Point2D, WallSegment


# Conversion: 1 foot = 0.3048 meters
FT_TO_M = 0.3048


def _color_to_rgba(color: tuple[int, int, int, int]) -> list[int]:
    return list(color)


def _pts_to_coords(points: list[Point2D]) -> list[tuple[float, float]]:
    """Convert Point2D list to coordinate tuples in meters."""
    return [(p.x * FT_TO_M, p.y * FT_TO_M) for p in points]


def _extrude_polygon(
    polygon: Polygon,
    height: float,
    z_offset: float = 0.0,
    color: tuple[int, int, int, int] = (200, 200, 200, 255),
) -> trimesh.Trimesh:
    """Extrude a 2D Shapely polygon to a 3D mesh."""
    mesh = trimesh.creation.extrude_polygon(polygon, height)
    # Move to z_offset
    mesh.apply_translation([0, 0, z_offset])
    mesh.visual.face_colors = np.tile(color, (len(mesh.faces), 1))
    return mesh


def _build_floor(floor_plan: FloorPlan) -> trimesh.Trimesh:
    """Build the floor plane from all room polygons."""
    room_polys = []
    for room in floor_plan.rooms:
        coords = _pts_to_coords(room.polygon)
        if len(coords) >= 3:
            poly = Polygon(coords)
            if poly.is_valid:
                room_polys.append(poly)

    if not room_polys:
        raise ValueError("No valid room polygons found")

    floor_union = unary_union(room_polys)
    height = FLOOR_THICKNESS_FT * FT_TO_M
    return _extrude_polygon(floor_union, height, z_offset=0.0, color=FLOOR_COLOR)


def _scene_bounds_m(floor_plan: FloorPlan) -> tuple[float, float, float, float]:
    """Return scene bounds in meters from room polygons and wall endpoints."""
    xs: list[float] = []
    ys: list[float] = []

    for room in floor_plan.rooms:
        for point in room.polygon:
            xs.append(point.x * FT_TO_M)
            ys.append(point.y * FT_TO_M)

    for wall in floor_plan.walls:
        xs.extend([wall.start.x * FT_TO_M, wall.end.x * FT_TO_M])
        ys.extend([wall.start.y * FT_TO_M, wall.end.y * FT_TO_M])

    if not xs or not ys:
        raise ValueError("No valid geometry found to size the floor plane")

    return min(xs), min(ys), max(xs), max(ys)


def _build_ground_plane(floor_plan: FloorPlan, margin_ft: float = 2.0) -> trimesh.Trimesh:
    """Build a full rectangular plane slightly larger than the plan footprint."""
    min_x, min_y, max_x, max_y = _scene_bounds_m(floor_plan)
    margin_m = margin_ft * FT_TO_M
    plane = box(
        min_x - margin_m,
        min_y - margin_m,
        max_x + margin_m,
        max_y + margin_m,
    )
    height = FLOOR_THICKNESS_FT * FT_TO_M
    return _extrude_polygon(plane, height, z_offset=0.0, color=FLOOR_COLOR)


def _build_ceiling_plane(
    floor_plan: FloorPlan, margin_ft: float = 2.0
) -> trimesh.Trimesh:
    """Build a ceiling plane matching the ground plane footprint."""
    min_x, min_y, max_x, max_y = _scene_bounds_m(floor_plan)
    margin_m = margin_ft * FT_TO_M
    plane = box(
        min_x - margin_m,
        min_y - margin_m,
        max_x + margin_m,
        max_y + margin_m,
    )
    height = FLOOR_THICKNESS_FT * FT_TO_M
    z_offset = (FLOOR_THICKNESS_FT + WALL_HEIGHT_FT) * FT_TO_M
    return _extrude_polygon(plane, height, z_offset=z_offset, color=FLOOR_COLOR)


def _center_scene_on_plan(scene: trimesh.Scene, floor_plan: FloorPlan) -> None:
    """Translate geometry so the plan footprint is centered at world origin."""
    min_x, min_y, max_x, max_y = _scene_bounds_m(floor_plan)
    center_x = (min_x + max_x) / 2
    center_y = (min_y + max_y) / 2
    translation = [-center_x, -center_y, 0.0]

    for geom in scene.geometry.values():
        geom.apply_translation(translation)


def _build_room_overlays(floor_plan: FloorPlan) -> list[trimesh.Trimesh]:
    """Build colored room overlay meshes slightly above the floor."""
    meshes = []
    z_offset = FLOOR_THICKNESS_FT * FT_TO_M + 0.001  # just above floor
    overlay_height = 0.005  # very thin

    for room in floor_plan.rooms:
        coords = _pts_to_coords(room.polygon)
        if len(coords) < 3:
            continue
        poly = Polygon(coords)
        if not poly.is_valid:
            poly = poly.buffer(0)
        if poly.is_empty:
            continue

        color = ROOM_COLORS.get(room.room_type, (200, 200, 200, 255))
        mesh = _extrude_polygon(poly, overlay_height, z_offset=z_offset, color=color)
        meshes.append(mesh)

    return meshes


def _wall_segment_to_polygon(wall: WallSegment, thickness_m: float) -> Polygon:
    """Convert a wall segment to a buffered polygon."""
    line = LineString([
        (wall.start.x * FT_TO_M, wall.start.y * FT_TO_M),
        (wall.end.x * FT_TO_M, wall.end.y * FT_TO_M),
    ])
    return line.buffer(thickness_m / 2, cap_style="flat")


def _find_door_on_wall(
    wall: WallSegment, door: DoorOpening
) -> tuple[float, float] | None:
    """Find where a door intersects a wall, returns (t_start, t_end) along the wall."""
    wx = wall.end.x - wall.start.x
    wy = wall.end.y - wall.start.y
    wall_len = (wx**2 + wy**2) ** 0.5
    if wall_len < 0.01:
        return None

    # Project door position onto wall
    dx = door.position.x - wall.start.x
    dy = door.position.y - wall.start.y
    t = (dx * wx + dy * wy) / (wall_len**2)

    half_door = (door.width / 2) / wall_len
    t_start = max(0.0, t - half_door)
    t_end = min(1.0, t + half_door)

    if t_end <= t_start:
        return None
    return (t_start, t_end)


def _split_wall_at_doors(
    wall: WallSegment, doors: list[tuple[float, float]]
) -> list[WallSegment]:
    """Split a wall segment into sub-segments, removing door gaps."""
    if not doors:
        return [wall]

    # Sort doors by position along wall
    doors_sorted = sorted(doors, key=lambda d: d[0])

    # Merge overlapping doors
    merged = [doors_sorted[0]]
    for start, end in doors_sorted[1:]:
        if start <= merged[-1][1]:
            merged[-1] = (merged[-1][0], max(merged[-1][1], end))
        else:
            merged.append((start, end))

    # Build wall segments between doors
    segments = []
    prev_end = 0.0
    for door_start, door_end in merged:
        if door_start > prev_end + 0.01:
            segments.append(_interpolate_wall(wall, prev_end, door_start))
        prev_end = door_end

    if prev_end < 0.99:
        segments.append(_interpolate_wall(wall, prev_end, 1.0))

    return segments


def _interpolate_wall(wall: WallSegment, t_start: float, t_end: float) -> WallSegment:
    """Create a sub-segment of a wall between t_start and t_end."""
    sx = wall.start.x + (wall.end.x - wall.start.x) * t_start
    sy = wall.start.y + (wall.end.y - wall.start.y) * t_start
    ex = wall.start.x + (wall.end.x - wall.start.x) * t_end
    ey = wall.start.y + (wall.end.y - wall.start.y) * t_end
    return WallSegment(
        start=Point2D(x=sx, y=sy),
        end=Point2D(x=ex, y=ey),
    )


def _build_walls(floor_plan: FloorPlan) -> list[trimesh.Trimesh]:
    """Build wall meshes with door openings cut out."""
    thickness_m = WALL_THICKNESS_FT * FT_TO_M
    wall_height_m = WALL_HEIGHT_FT * FT_TO_M
    floor_top = FLOOR_THICKNESS_FT * FT_TO_M

    meshes = []

    for i, wall in enumerate(floor_plan.walls):
        # Find all doors on this wall
        door_gaps = []
        for door in floor_plan.doors:
            if door.wall_index == i:
                gap = _find_door_on_wall(wall, door)
                if gap:
                    door_gaps.append(gap)

        # Split wall at door positions
        sub_walls = _split_wall_at_doors(wall, door_gaps)

        for sub_wall in sub_walls:
            poly = _wall_segment_to_polygon(sub_wall, thickness_m)
            if poly.is_valid and not poly.is_empty:
                mesh = _extrude_polygon(
                    poly, wall_height_m, z_offset=floor_top, color=WALL_COLOR
                )
                meshes.append(mesh)

    return meshes


def generate_3d(floor_plan: FloorPlan, output_path: str | Path) -> Path:
    """Generate a 3D GLB file from floor plan data.

    Args:
        floor_plan: Validated FloorPlan data.
        output_path: Where to save the .glb file.

    Returns:
        Path to the saved file.
    """
    output_path = Path(output_path)
    output_path.parent.mkdir(parents=True, exist_ok=True)

    scene = trimesh.Scene()

    ground_plane = _build_ground_plane(floor_plan)
    scene.add_geometry(ground_plane, geom_name="ground_plane")

    ceiling_plane = _build_ceiling_plane(floor_plan)
    scene.add_geometry(ceiling_plane, geom_name="ceiling_plane")

    # Build walls
    wall_meshes = _build_walls(floor_plan)
    for i, wall_mesh in enumerate(wall_meshes):
        scene.add_geometry(wall_mesh, geom_name=f"wall_{i}")

    _center_scene_on_plan(scene, floor_plan)

    # Bake Z-up → Y-up rotation into every mesh's vertices.
    # GLTF/Marble uses Y-up; our geometry is built Z-up.
    # Rotating -90° around X maps: Z→+Y (up), Y→-Z (depth).
    rotation = trimesh.transformations.rotation_matrix(
        angle=-np.pi / 2, direction=[1, 0, 0]
    )
    for geom in scene.geometry.values():
        geom.apply_transform(rotation)

    # Export as GLB
    scene.export(str(output_path), file_type="glb")
    print(f"Saved 3D model to {output_path}")
    print(f"  Rooms: {len(floor_plan.rooms)}")
    print(f"  Walls: {len(wall_meshes)} segments")
    print(f"  Doors: {len(floor_plan.doors)}")

    return output_path
