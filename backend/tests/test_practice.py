from datetime import date, timedelta
from statistics import mean

import pytest

import benchmark_practice as bench
from simulation.patterns import Shopper, phase, products, volumes


def test_training_year():
    start = date(2025, 12, 25)
    counts = volumes(start)
    assert counts == volumes(start) and len(counts) == 365 and sum(counts) == 10950
    assert min(counts) > 0 and max(counts) < 898
    rows = products()
    assert len(rows) == len({p["code"] for p in rows.values()}) == 5000
    shopper = Shopper(rows)
    hits = [0] * len(shopper.missions)
    flags = []
    for i, n in enumerate(counts):
        day = start + timedelta(days=i)
        flags.append(phase(day))
        for _ in range(n):
            basket = shopper.basket(day)
            assert basket and len(basket) == len(set(basket))
            for j, (a,b,_) in enumerate(shopper.missions):
                hits[j] += a in basket and b in basket
    assert min(hits) > 50
    for flag in (0, 1):
        assert mean(n for n,f in zip(counts,flags) if f[flag]) > mean(n for n,f in zip(counts,flags) if not f[flag])


@pytest.mark.parametrize("horizon", [7,30])
def test_reserved_days_are_never_passed_to_models(monkeypatch, horizon):
    def predict(series, h):
        assert h == horizon and series == ((1,)*180,)
        return [dict(units=h, scores=[dict(units=h)]*3)]
    monkeypatch.setattr(bench, "compare", predict)
    result = bench.holdout([[1]*180+[2]*horizon, [0]*180+[10]*horizon], horizon)
    assert result["products"] == 1 and result["units"] == 2*horizon
    assert len(result["metrics"]) == 4
    for row in result["metrics"].values():
        assert row == dict(mae=horizon, rmse=horizon, wape=50)


def test_main_is_not_a_benchmark_target():
    with pytest.raises(ValueError):
        bench.benchmark("main")
