"""Constants for 3D model generation."""

WALL_HEIGHT_FT = 8.5
WALL_THICKNESS_FT = 0.5
FLOOR_THICKNESS_FT = 0.1

# Colors per room type (RGBA 0-255)
ROOM_COLORS: dict[str, tuple[int, int, int, int]] = {
    "bedroom": (173, 216, 230, 255),    # light blue
    "living": (255, 228, 181, 255),      # moccasin / warm tan
    "kitchen": (255, 218, 185, 255),     # peach puff
    "bath": (176, 224, 230, 255),        # powder blue
    "entry": (222, 184, 135, 255),       # burlywood
    "utility": (211, 211, 211, 255),     # light gray
}

WALL_COLOR: tuple[int, int, int, int] = (245, 245, 240, 255)  # off-white
FLOOR_COLOR: tuple[int, int, int, int] = (200, 200, 195, 255)  # light gray
