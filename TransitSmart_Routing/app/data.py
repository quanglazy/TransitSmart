import math
import time
from dataclasses import dataclass, field

import psycopg

from . import config

EARTH_RADIUS_M = 6371000


def haversine_m(lat1, lng1, lat2, lng2):
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    d_phi = math.radians(lat2 - lat1)
    d_lambda = math.radians(lng2 - lng1)
    a = math.sin(d_phi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(d_lambda / 2) ** 2
    return 2 * EARTH_RADIUS_M * math.asin(math.sqrt(a))


def walk_seconds(distance_m):
    return int(round(distance_m * config.WALK_DETOUR_FACTOR / config.WALK_SPEED_M_PER_SEC))


@dataclass
class Stop:
    id: str
    name: str
    lat: float
    lng: float


@dataclass
class Trip:
    trip_id: str
    arrivals: list
    departures: list


@dataclass
class Pattern:
    route_id: str
    route_name: str
    fare: int
    stops: list
    trips: list = field(default_factory=list)


class TransitData:
    def __init__(self):
        self.stops = []
        self.stop_index = {}
        self.patterns = []
        self.patterns_by_stop = []
        self.footpaths = []
        self.service_start = None
        self.service_end = None
        self.loaded_at = None
        self._grid = {}

    def load(self):
        started = time.time()
        with psycopg.connect(config.DATABASE_URL) as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT id, name, lat, lng FROM stops ORDER BY id")
                for stop_id, name, lat, lng in cur.fetchall():
                    self.stop_index[stop_id] = len(self.stops)
                    self.stops.append(Stop(stop_id, name, float(lat), float(lng)))

                cur.execute("SELECT id, long_name, short_name, fare FROM routes")
                routes = {
                    route_id: (long_name or short_name or route_id, fare or 0)
                    for route_id, long_name, short_name, fare in cur.fetchall()
                }

                cur.execute(
                    """
                    SELECT t.route_id, st.trip_id, st.stop_id,
                           EXTRACT(EPOCH FROM st.arrival_time)::int,
                           EXTRACT(EPOCH FROM st.departure_time)::int
                    FROM stop_times st
                    JOIN trips t ON t.trip_id = st.trip_id
                    ORDER BY t.route_id, st.trip_id, st.stop_sequence
                    """
                )
                rows = cur.fetchall()

        self._build_patterns(rows, routes)
        self._build_grid()
        self._build_footpaths()
        self.loaded_at = time.time()
        return round(self.loaded_at - started, 2)

    def _build_patterns(self, rows, routes):
        trips = {}
        for route_id, trip_id, stop_id, arrival, departure in rows:
            if stop_id not in self.stop_index:
                continue
            item = trips.setdefault(trip_id, {"route_id": route_id, "stops": [], "arr": [], "dep": []})
            item["stops"].append(self.stop_index[stop_id])
            item["arr"].append(arrival)
            item["dep"].append(departure)

        pattern_keys = {}
        for trip_id, item in trips.items():
            if len(item["stops"]) < 2:
                continue
            key = (item["route_id"], tuple(item["stops"]))
            if key not in pattern_keys:
                route_name, fare = routes.get(item["route_id"], (item["route_id"], 0))
                pattern_keys[key] = len(self.patterns)
                self.patterns.append(Pattern(item["route_id"], route_name, fare, list(item["stops"])))
            self.patterns[pattern_keys[key]].trips.append(Trip(trip_id, item["arr"], item["dep"]))

        self.patterns_by_stop = [[] for _ in self.stops]
        all_departures = []
        for pattern_idx, pattern in enumerate(self.patterns):
            pattern.trips.sort(key=lambda trip: trip.departures[0])
            for position, stop_idx in enumerate(pattern.stops):
                self.patterns_by_stop[stop_idx].append((pattern_idx, position))
            for trip in pattern.trips:
                all_departures.append(trip.departures[0])
                all_departures.append(trip.arrivals[-1])

        if all_departures:
            self.service_start = min(all_departures)
            self.service_end = max(all_departures)
        else:
            print("WARNING: no stop_times/trips found in the database; routing will return no results")
            self.service_start = 0
            self.service_end = 0

    def _cell(self, lat, lng):
        size = 0.005
        return int(lat // size), int(lng // size)

    def _build_grid(self):
        self._grid = {}
        for idx, stop in enumerate(self.stops):
            self._grid.setdefault(self._cell(stop.lat, stop.lng), []).append(idx)

    def stops_within(self, lat, lng, radius_m):
        row, col = self._cell(lat, lng)
        reach = int(radius_m // 500) + 1
        result = []
        for d_row in range(-reach, reach + 1):
            for d_col in range(-reach, reach + 1):
                for idx in self._grid.get((row + d_row, col + d_col), []):
                    stop = self.stops[idx]
                    distance = haversine_m(lat, lng, stop.lat, stop.lng)
                    if distance <= radius_m:
                        result.append((idx, distance))
        return result

    def _build_footpaths(self):
        self.footpaths = []
        for idx, stop in enumerate(self.stops):
            paths = []
            for other, distance in self.stops_within(stop.lat, stop.lng, config.TRANSFER_RADIUS_M):
                if other != idx:
                    paths.append((other, walk_seconds(distance), distance))
            self.footpaths.append(paths)

    def stats(self):
        return {
            "stops": len(self.stops),
            "patterns": len(self.patterns),
            "trips": sum(len(p.trips) for p in self.patterns),
            "footpaths": sum(len(f) for f in self.footpaths),
            "service_start": format_time(self.service_start),
            "service_end": format_time(self.service_end),
        }


def format_time(seconds):
    if seconds is None:
        return None
    seconds = int(seconds)
    return f"{seconds // 3600:02d}:{seconds % 3600 // 60:02d}:{seconds % 60:02d}"


def parse_time(value):
    parts = value.split(":")
    if len(parts) not in (2, 3) or not all(part.isdigit() for part in parts):
        raise ValueError("time must be HH:MM or HH:MM:SS")
    hours, minutes = int(parts[0]), int(parts[1])
    seconds = int(parts[2]) if len(parts) == 3 else 0
    if hours > 23 or minutes > 59 or seconds > 59:
        raise ValueError("time out of range")
    return hours * 3600 + minutes * 60 + seconds
