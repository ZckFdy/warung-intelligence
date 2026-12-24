from datetime import timedelta
from math import sqrt

import pytest

from forecast import TEST, VALIDATION, evaluate, features, scores
from simulation import PROFILES, START, simulate, validate


def test_reproducible_and_balanced():
    raw = simulate()
    validate(raw)
    assert raw == simulate()
    assert len(raw) == 270
    assert {r["source"] for r in raw} == {"synthetic"}
    with pytest.raises(ValueError, match="duplicate"):
        validate(raw + raw[:1])
    raw[0]["opening_stock"] += 1
    with pytest.raises(ValueError, match="mismatch"):
        validate(raw)


def test_missing_closed_and_stockouts_are_not_zero_demand():
    rows = list(features(simulate()))
    assert any(r["units_sold"] == 0 and not r["excluded"] for r in rows)
    for reason in ("stockout", "closed", "missing"):
        row = next(r for r in rows if r["excluded"] == reason)
        if reason == "missing":
            assert row["units_sold"] is None
        following = [r for r in rows if r["product_id"] == row["product_id"]
                     and 0 < (r["date"] - row["date"]).days <= 7]
        assert len(following) == 7
        assert all(r["excluded"] and r["mean_7"] is None for r in following)


def test_features_use_only_previous_calendar_days():
    raw = simulate()
    for row, value in zip(raw[:7], [4, 6, 5, 7, 8, 9, 3], strict=True):
        row["units_sold"] = value
    target = START + timedelta(days=7)
    for value in [0, 9000]:
        raw[7]["units_sold"] = value
        day = next(r for r in features(raw[::-1]) if r["product_id"] == "MI01" and r["date"] == target)
        assert (day["lag_1"], day["lag_7"], day["mean_7"]) == (3, 4, 6)


def test_metrics_and_matching_dates():
    assert scores([4, 6, 8], [3, 6, 10]) == pytest.approx((1, sqrt(5 / 3)))
    rows = list(features(simulate()))
    metrics, predictions, decisions = evaluate(rows)
    assert len(decisions) == len(PROFILES)
    for score in metrics:
        group = [r for r in predictions if all(r[k] == score[k] for k in ("product_id", "model", "split"))]
        start = VALIDATION if score["split"] == "validation" else TEST
        assert {r["date"] for r in group} == {start + timedelta(days=i) for i in range(14)}
        assert len(group) == score["scored_days"] == 14
        assert min(r["prediction"] for r in group) >= 0
        assert sum(r["absolute_error"] for r in group) / 14 == pytest.approx(score["mae"])


def test_future_observations_cannot_change_first_forecast_or_selection():
    rows = list(features(simulate()))
    _, original, decisions = evaluate(rows)
    raw = simulate()
    for r in raw:
        if r["date"] >= TEST:
            r["units_sold"] += 100
    _, changed, new_decisions = evaluate(list(features(raw)))
    assert [d["validation_winner"] for d in decisions] == [d["validation_winner"] for d in new_decisions]
    for period in (VALIDATION, TEST):
        def first(records):
            return [r["prediction"] for r in records if r["date"] == period]
        assert first(original) == pytest.approx(first(changed))
