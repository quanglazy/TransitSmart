import bisect

from . import config
from .data import format_time, haversine_m, parse_time, walk_seconds

INF = float("inf")


class RaptorRouter:
    def __init__(self, data):
        self.data = data
        self.departure_index = []
        for pattern in data.patterns:
            per_position = []
            for position in range(len(pattern.stops)):
                per_position.append(sorted(
                    (trip.departures[position], trip_idx) for trip_idx, trip in enumerate(pattern.trips)
                ))
            self.departure_index.append(per_position)

    def earliest_trip(self, pattern_idx, position, ready_time):
        departures = self.departure_index[pattern_idx][position]
        i = bisect.bisect_left(departures, (ready_time, -1))
        if i == len(departures):
            return None
        return departures[i][1]

    def find_routes(self, lat_from, lng_from, lat_to, lng_to, start_time, max_transfers, max_walk_m=config.MAX_WALK_M):
        journeys, reason = self.transit_journeys(lat_from, lng_from, lat_to, lng_to, start_time, max_transfers, max_walk_m)
        direct = haversine_m(lat_from, lng_from, lat_to, lng_to)
        if direct <= max_walk_m:
            journeys.append(walk_only_journey(self.data, start_time, (lat_from, lng_from), (lat_to, lng_to), direct))
            reason = None
        return select_alternatives(journeys), reason

    def transit_journeys(self, lat_from, lng_from, lat_to, lng_to, start_time, max_transfers, max_walk_m):
        data = self.data
        access = {idx: dist for idx, dist in data.stops_within(lat_from, lng_from, max_walk_m)}
        egress = {idx: dist for idx, dist in data.stops_within(lat_to, lng_to, max_walk_m)}

        if not access:
            return [], "no_stops_near_origin"
        if not egress:
            return [], "no_stops_near_destination"
        if start_time > data.service_end:
            return [], "outside_service_hours"

        rounds = max_transfers + 1
        n = len(data.stops)
        best = [INF] * n
        access_arrival = [INF] * n
        trip_arrival = [[INF] * n for _ in range(rounds + 1)]
        trip_parent = [dict() for _ in range(rounds + 1)]
        walk_arrival = [[INF] * n for _ in range(rounds + 1)]
        walk_parent = [dict() for _ in range(rounds + 1)]

        marked = set()
        for stop_idx, distance in access.items():
            arrival = start_time + walk_seconds(distance)
            access_arrival[stop_idx] = arrival
            best[stop_idx] = arrival
            marked.add(stop_idx)

        def label(k, stop_idx):
            if k == 0:
                return access_arrival[stop_idx], "access"
            if trip_arrival[k][stop_idx] <= walk_arrival[k][stop_idx]:
                return trip_arrival[k][stop_idx], "trip"
            return walk_arrival[k][stop_idx], "walk"

        for k in range(1, rounds + 1):
            queue = {}
            for stop_idx in marked:
                for pattern_idx, position in data.patterns_by_stop[stop_idx]:
                    if pattern_idx not in queue or position < queue[pattern_idx]:
                        queue[pattern_idx] = position

            marked_by_trip = set()
            for pattern_idx, start_position in queue.items():
                pattern = data.patterns[pattern_idx]
                trip_idx = None
                board_position = None
                board_kind = None

                for position in range(start_position, len(pattern.stops)):
                    stop_idx = pattern.stops[position]

                    if trip_idx is not None:
                        arrival = pattern.trips[trip_idx].arrivals[position]
                        if arrival < best[stop_idx]:
                            trip_arrival[k][stop_idx] = arrival
                            trip_parent[k][stop_idx] = (pattern_idx, trip_idx, board_position, position, board_kind)
                            best[stop_idx] = arrival
                            marked_by_trip.add(stop_idx)

                    previous_time, previous_kind = label(k - 1, stop_idx)
                    if previous_time == INF:
                        continue
                    ready_time = previous_time + (config.TRANSFER_BUFFER_SEC if k > 1 else 0)
                    current_departure = pattern.trips[trip_idx].departures[position] if trip_idx is not None else INF
                    if ready_time <= current_departure:
                        candidate = self.earliest_trip(pattern_idx, position, ready_time)
                        if candidate is not None and pattern.trips[candidate].departures[position] < current_departure:
                            trip_idx = candidate
                            board_position = position
                            board_kind = previous_kind

            marked = set(marked_by_trip)
            for stop_idx in marked_by_trip:
                start = trip_arrival[k][stop_idx]
                for other, seconds, distance in data.footpaths[stop_idx]:
                    arrival = start + seconds
                    if arrival < best[other]:
                        walk_arrival[k][other] = arrival
                        walk_parent[k][other] = (stop_idx, seconds, distance)
                        best[other] = arrival
                        marked.add(other)

            if not marked:
                break

        candidates = []
        for k in range(1, rounds + 1):
            for stop_idx, distance in egress.items():
                if trip_arrival[k][stop_idx] == INF:
                    continue
                arrival = trip_arrival[k][stop_idx] + walk_seconds(distance)
                candidates.append((arrival, k, stop_idx, distance))

        if not candidates:
            no_trip_after_start = all(
                self.earliest_trip(p, pos, start_time) is None
                for stop_idx in access
                for p, pos in data.patterns_by_stop[stop_idx]
            )
            return [], "outside_service_hours" if no_trip_after_start else "no_connection"

        state = {
            "access_arrival": access_arrival,
            "access": access,
            "trip_parent": trip_parent,
            "walk_parent": walk_parent,
            "walk_arrival": walk_arrival,
            "trip_arrival": trip_arrival,
        }
        journeys = {}
        for arrival, k, stop_idx, distance in sorted(candidates):
            journey = self.build_journey(state, k, stop_idx, distance, start_time,
                                         (lat_from, lng_from), (lat_to, lng_to))
            signature = tuple(
                (seg["lineId"], seg["from_stop"], seg["to_stop"]) for seg in journey["segments"] if seg["mode"] == "bus"
            )
            line_signature = tuple(seg["lineId"] for seg in journey["segments"] if seg["mode"] == "bus")
            key = line_signature or signature
            if key not in journeys:
                journeys[key] = journey

        return list(journeys.values()), None

    def build_journey(self, state, k, stop_idx, egress_distance, start_time, origin, destination):
        data = self.data
        legs = []

        egress_seconds = walk_seconds(egress_distance)
        final_arrival = state["trip_arrival"][k][stop_idx] + egress_seconds
        legs.append(walk_leg(data, stop_idx, None, state["trip_arrival"][k][stop_idx], egress_seconds,
                             egress_distance, destination=destination))

        current_stop, current_k, kind = stop_idx, k, "trip"
        while True:
            if kind == "access":
                distance = state["access"][current_stop]
                seconds = walk_seconds(distance)
                legs.append(walk_leg(data, None, current_stop, start_time, seconds, distance, origin=origin))
                break

            if kind == "walk":
                from_stop, seconds, distance = state["walk_parent"][current_k][current_stop]
                start = state["walk_arrival"][current_k][current_stop] - seconds
                legs.append(walk_leg(data, from_stop, current_stop, start, seconds, distance))
                current_stop, kind = from_stop, "trip"
                continue

            pattern_idx, trip_idx, board_position, alight_position, board_kind = state["trip_parent"][current_k][current_stop]
            pattern = data.patterns[pattern_idx]
            trip = pattern.trips[trip_idx]
            board_stop = pattern.stops[board_position]
            if board_kind == "access":
                ready = state["access_arrival"][board_stop]
            elif board_kind == "walk":
                ready = state["walk_arrival"][current_k - 1][board_stop]
            else:
                ready = state["trip_arrival"][current_k - 1][board_stop]
            legs.append(bus_leg(data, pattern, trip, board_position, alight_position, ready))
            current_stop, current_k, kind = board_stop, current_k - 1, board_kind

        legs.reverse()
        segments = [leg for leg in legs if leg["mode"] == "bus" or leg["distance_meters"] >= 1]
        return summarize(segments, start_time, final_arrival)


def stop_point(stop):
    return {"lat": stop.lat, "lng": stop.lng}


def walk_leg(data, from_stop, to_stop, start, seconds, distance, origin=None, destination=None):
    from_obj = data.stops[from_stop] if from_stop is not None else None
    to_obj = data.stops[to_stop] if to_stop is not None else None
    return {
        "mode": "walk",
        "from_stop": from_obj.id if from_obj else None,
        "to_stop": to_obj.id if to_obj else None,
        "fromStopName": from_obj.name if from_obj else None,
        "toStopName": to_obj.name if to_obj else None,
        "from_coordinates": stop_point(from_obj) if from_obj else {"lat": origin[0], "lng": origin[1]},
        "to_coordinates": stop_point(to_obj) if to_obj else {"lat": destination[0], "lng": destination[1]},
        "departure_time": format_time(start),
        "arrival_time": format_time(start + seconds),
        "duration_sec": seconds,
        "distance_meters": round(distance),
    }


def bus_leg(data, pattern, trip, board_position, alight_position, ready_time):
    board_stop = data.stops[pattern.stops[board_position]]
    alight_stop = data.stops[pattern.stops[alight_position]]
    departure = trip.departures[board_position]
    arrival = trip.arrivals[alight_position]
    ride_stops = [data.stops[idx] for idx in pattern.stops[board_position:alight_position + 1]]
    return {
        "mode": "bus",
        "lineId": pattern.route_id,
        "lineName": pattern.route_name,
        "headsign": data.stops[pattern.stops[-1]].name,
        "trip_id": trip.trip_id,
        "from_stop": board_stop.id,
        "to_stop": alight_stop.id,
        "fromStopName": board_stop.name,
        "toStopName": alight_stop.name,
        "from_coordinates": stop_point(board_stop),
        "to_coordinates": stop_point(alight_stop),
        "departure_time": format_time(departure),
        "arrival_time": format_time(arrival),
        "duration_sec": arrival - departure,
        "waiting_time_sec": departure - ready_time,
        "num_stops": alight_position - board_position,
        "fare": pattern.fare,
        "path": [[stop.lat, stop.lng] for stop in ride_stops],
    }


def walk_only_journey(data, start_time, origin, destination, distance):
    seconds = walk_seconds(distance)
    leg = walk_leg(data, None, None, start_time, seconds, distance, origin=origin, destination=destination)
    return {
        "summary": "",
        "details": {
            "requested_time": format_time(start_time),
            "departure_time": format_time(start_time),
            "initial_wait_sec": 0,
            "boarding_time": None,
            "arrival_time": format_time(start_time + seconds),
            "arrival_sec": start_time + seconds,
            "total_time_sec": seconds,
            "walking_time_sec": seconds,
            "walking_distance_m": round(distance),
            "transit_time_sec": 0,
            "waiting_time_sec": 0,
            "transfers_count": 0,
            "total_fare": 0,
        },
        "segments": [leg],
    }


def shift_leg(segment, seconds):
    segment["departure_time"] = format_time(parse_time(segment["departure_time"]) + seconds)
    segment["arrival_time"] = format_time(parse_time(segment["arrival_time"]) + seconds)


def summarize(segments, start_time, arrival_time):
    bus_segments = [seg for seg in segments if seg["mode"] == "bus"]
    walk_segments = [seg for seg in segments if seg["mode"] == "walk"]

    first_bus = bus_segments[0]
    initial_wait = first_bus["waiting_time_sec"]
    first_bus["waiting_time_sec"] = 0
    for segment in segments:
        if segment is first_bus:
            break
        shift_leg(segment, initial_wait)
    leave_at = start_time + initial_wait

    walking = sum(seg["duration_sec"] for seg in walk_segments)
    transit = sum(seg["duration_sec"] for seg in bus_segments)
    waiting = sum(seg["waiting_time_sec"] for seg in bus_segments)
    return {
        "summary": " → ".join(seg["lineName"] for seg in bus_segments),
        "details": {
            "requested_time": format_time(start_time),
            "departure_time": format_time(leave_at),
            "initial_wait_sec": initial_wait,
            "boarding_time": first_bus["departure_time"],
            "arrival_time": format_time(arrival_time),
            "arrival_sec": arrival_time,
            "total_time_sec": arrival_time - leave_at,
            "walking_time_sec": walking,
            "walking_distance_m": sum(seg["distance_meters"] for seg in walk_segments),
            "transit_time_sec": transit,
            "waiting_time_sec": waiting,
            "transfers_count": len(bus_segments) - 1,
            "total_fare": sum(seg["fare"] for seg in bus_segments),
        },
        "segments": segments,
    }


def select_alternatives(journeys):
    if not journeys:
        return []
    earliest = min(j["details"]["arrival_sec"] for j in journeys)
    in_window = [j for j in journeys if j["details"]["arrival_sec"] <= earliest + config.ALTERNATIVE_WINDOW_SEC]

    def dominated(a, b):
        da, db = a["details"], b["details"]
        keys = ("arrival_sec", "transfers_count", "walking_time_sec")
        return all(db[key] <= da[key] for key in keys) and any(db[key] < da[key] for key in keys)

    pareto = [j for j in in_window if not any(dominated(j, other) for other in in_window if other is not j)]
    pareto.sort(key=lambda j: (j["details"]["arrival_sec"], j["details"]["transfers_count"]))
    return pareto[:config.MAX_ROUTES_RETURNED]
