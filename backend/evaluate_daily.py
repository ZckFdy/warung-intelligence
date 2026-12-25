"""Archive read-only reports locally. Run from the backend virtual environment."""
import json
from pathlib import Path

from app.evaluation import evaluate
from app.products import database
from practice import NAME, SCENARIO, url
from sqlalchemy import text


def archive(mode):
    source = url(".env", "DATABASE_URL")
    if mode == "practice":
        source = source.set(database=NAME)
    engine = database(source.render_as_string(hide_password=False))
    folder = Path(__file__).resolve().parent / ".local/evaluations" / ("practice-h30" if mode == "practice" and NAME == SCENARIO else mode)
    folder.mkdir(exist_ok=True, parents=True)
    for horizon in (7, 30):
        with engine.begin() as db:
            result = evaluate(db, horizon)
            if db.scalar(text("SELECT practice FROM store_mode WHERE singleton")) != (mode == "practice"):
                raise RuntimeError("Unexpected store mode")
        path = folder / f"{result['through']}-{horizon}.json"
        tmp = path.with_suffix(".tmp")
        tmp.write_text(json.dumps(result, default=str, allow_nan=False), encoding="utf8")
        tmp.replace(path)
        print(mode, path.name, len(result["items"]), len(result["declines"]))


if __name__ == "__main__":
    for store in ("main", "practice"):
        archive(store)
