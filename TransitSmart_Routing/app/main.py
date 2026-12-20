from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Query

from . import config
from .data import TransitData, format_time, parse_time
from .raptor import RaptorRouter

state = {}


@asynccontextmanager
async def lifespan(app: FastAPI):
    data = TransitData()
    seconds = data.load()
    state["data"] = data
    state["router"] = RaptorRouter(data)
    print(f"Loaded transit data in {seconds}s: {data.stats()}")
    yield
    state.clear()


app = FastAPI(title="TransitSmart Routing Service", lifespan=lifespan)


@app.get("/health")
def health():
    data = state.get("data")
    if data is None:
        raise HTTPException(status_code=503, detail="Transit data is not loaded")
    return {"status": "ok", "data": data.stats()}


@app.post("/reload")
def reload_data():
    data = TransitData()
    seconds = data.load()
    state["router"] = RaptorRouter(data)
    state["data"] = data
    return {"status": "ok", "seconds": seconds, "data": data.stats()}


@app.get("/find_route")
def find_route(
    lat_from: float = Query(..., ge=-90, le=90),
    lon_from: float = Query(..., ge=-180, le=180),
    lat_to: float = Query(..., ge=-90, le=90),
    lon_to: float = Query(..., ge=-180, le=180),
    time: str = Query(..., description="Departure time HH:MM or HH:MM:SS"),
    max_transfers: int = Query(config.DEFAULT_MAX_TRANSFERS, ge=0, le=config.MAX_TRANSFERS_LIMIT),
    max_walk_m: int = Query(config.MAX_WALK_M, ge=config.MIN_WALK_M, le=config.MAX_WALK_M),
):
    try:
        start_time = parse_time(time)
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error))

    data = state["data"]
    routes, reason = state["router"].find_routes(lat_from, lon_from, lat_to, lon_to, start_time, max_transfers, max_walk_m)
    return {
        "query": {
            "from": {"lat": lat_from, "lng": lon_from},
            "to": {"lat": lat_to, "lng": lon_to},
            "departure_time": format_time(start_time),
            "max_transfers": max_transfers,
            "max_walk_m": max_walk_m,
        },
        "service_hours": {"start": format_time(data.service_start), "end": format_time(data.service_end)},
        "reason": reason,
        "routes": routes,
    }
