"""Pydantic models for floor plan data."""

from pydantic import BaseModel


class Point2D(BaseModel):
    """A 2D point in feet coordinates."""
    x: float
    y: float


class WallSegment(BaseModel):
    """A wall defined by start and end points."""
    start: Point2D
    end: Point2D


class DoorOpening(BaseModel):
    """A door opening along a wall."""
    position: Point2D
    width: float  # in feet
    wall_index: int  # index into FloorPlan.walls


class Room(BaseModel):
    """A room defined by a polygon and metadata."""
    name: str
    room_type: str  # bedroom, living, kitchen, bath, entry, utility
    polygon: list[Point2D]  # closed polygon vertices (first != last)
    label_width_ft: float | None = None  # labeled dimension if available
    label_depth_ft: float | None = None


class FloorPlan(BaseModel):
    """Complete floor plan extracted from an image."""
    rooms: list[Room]
    walls: list[WallSegment]
    doors: list[DoorOpening]
    image_width_px: int | None = None
    image_height_px: int | None = None
    scale_ft_per_px: float | None = None
