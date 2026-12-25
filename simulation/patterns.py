"""Fictional shopping missions for H30. No real sales or customer data."""
from datetime import timedelta
from random import Random

from simulation.generate import catalog


def products():
    rows = catalog()
    # Replace two generic variants only in this practice scenario.
    for index, name, category, cost, retail in (
        (4998, "Telur ayam 6 butir", "Sembako", 10500, 12500),
        (4999, "Kopi bubuk 100 g", "Minuman", 7500, 9500),
    ):
        rows[index].update(name=name, category=category, cost=cost, retail=retail,
                           wholesale=retail-500)
    return dict(enumerate(rows, 1))


def phase(day):
    return day.weekday() >= 5, day.day >= 25 or day.day <= 5


def volumes(start):
    rng = Random(3001)
    weights = []
    for i in range(365):
        weekend, payday = phase(start + timedelta(days=i))
        weights.append((1 + .24*weekend + .18*payday) * rng.uniform(.82, 1.18))
    total = sum(weights)
    quotas = [10950*w/total for w in weights]
    counts = [int(q) for q in quotas]
    for i in sorted(range(365), key=lambda i: quotas[i]-counts[i], reverse=True)[:10950-sum(counts)]:
        counts[i] += 1
    return counts


class Shopper:
    def __init__(self, rows):
        self.rng = Random(3002)
        self.all = list(rows)
        self.popular = [i for i,p in rows.items() if not p["name"].startswith("Demo")]
        self.popular += self.rng.sample([i for i in self.all if i not in self.popular], 60)
        by_name = {p["name"]: i for i, p in rows.items()}
        self.missions = [
            (by_name[a], by_name[b], probability) for a,b,probability in (
                ("Indomie Mi goreng 80 g", "Telur ayam 6 butir", .52),
                ("Kopi bubuk 100 g", "Demo 00 Gula pasir 1000 g", .45),
                ("Rinso Detergen cair 500 ml", "Sunlight Sabun cuci piring 250 ml", .42),
                ("Lifebuoy Sabun mandi 100 ml", "Sunsilk Sampo 100 ml", .36),
                ("Demo 00 Biskuit 100 g", "Demo 00 Teh 250 ml", .47),
                ("Demo 00 Beras 5000 g", "Demo 00 Kecap manis 200 ml", .34),
            )
        ]

    def basket(self, day):
        rng = self.rng
        weekend, payday = phase(day)
        if rng.random() < .52:
            return rng.sample(self.popular if rng.random() < .62 else self.all,
                              rng.choice([1, 1, 2, 2, 3, 4]))
        a,b,prob = rng.choices(self.missions, weights=[
            5, 3, 2+4*payday, 2+2*payday, 2+5*weekend, 1+4*payday])[0]
        items = [a] if rng.random() < .78 else [b]
        if rng.random() < prob:
            items = [a, b]
        if rng.random() < .35:
            items.append(rng.choice(self.all))
        return list(dict.fromkeys(items))
