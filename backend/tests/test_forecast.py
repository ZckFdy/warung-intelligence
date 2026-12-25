import numpy as np
import pytest

from app import forecast


@pytest.mark.parametrize("horizon", [7, 30])
def test_constant_and_undefined_wape(horizon):
    stable, empty = forecast.compare(((4,) * 180, (0,) * 180), horizon)
    assert stable["model"] == "Moving Average"
    assert stable["units"] == horizon * 4
    assert [s["model"] for s in stable["scores"]] == list(forecast.MODELS)
    assert all(s["mae"] == s["wape"] == 0 for s in stable["scores"])
    assert all(s["wape"] is None for s in empty["scores"])


def test_rolling_validation_uses_past_only(monkeypatch):
    history = (1,) * 90 + (2,) * 30 + (3,) * 30 + (4,) * 30
    calls = []

    def predict(past, horizon):
        calls.append(len(past[0]))
        assert tuple(past[0]) == history[:calls[-1]]
        return np.array([[0, 60, 90]])

    monkeypatch.setattr(forecast, "predict", predict)
    forecast.compare.cache_clear()
    result, = forecast.compare((history,), 30)
    assert result["rmse"][2] == 24.49
    assert [w["actual"] for w in result["windows"]] == [60, 90, 120]
    assert result["windows"][1]["predicted"] == [0, 60, 90]
    assert calls == [90, 120, 150, 180]
    assert result["model"] == "Random Forest" and result["units"] == 90
    assert result["scores"][2] == dict(model="Random Forest", units=90, mae=20, wape=22.22)
    forecast.compare.cache_clear()


def test_calendar():
    from app.evaluation import calendar_errors
    phase = [i % 30 < 10 for i in range(180)]
    assert calendar_errors([i % 7 for i in range(180)], phase)[1] == 0
    assert calendar_errors(phase, phase)[2] == 0
    assert calendar_errors([1] * 180, phase) == [0, 0, 0]


def test_invalid_windows():
    with pytest.raises(ValueError):
        forecast.compare(((1,) * 180,), 14)
    with pytest.raises(ValueError):
        forecast.compare(((1,) * 179,), 7)
