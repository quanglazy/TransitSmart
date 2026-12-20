import os
from pathlib import Path

from dotenv import load_dotenv

load_dotenv(Path(__file__).resolve().parent.parent / ".env")

DATABASE_URL = os.getenv("DATABASE_URL")

WALK_SPEED_M_PER_SEC = 5000 / 3600
WALK_DETOUR_FACTOR = 1.25
MIN_WALK_M = 100
MAX_WALK_M = 1000
TRANSFER_RADIUS_M = 300
TRANSFER_BUFFER_SEC = 60
DEFAULT_MAX_TRANSFERS = 2
MAX_TRANSFERS_LIMIT = 3
MAX_ROUTES_RETURNED = 5
ALTERNATIVE_WINDOW_SEC = 30 * 60
