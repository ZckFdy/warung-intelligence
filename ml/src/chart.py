"""Draw the synthetic calendar without connecting through missing observations."""
from simulation import PROFILES, START


def write_chart(path, rows):
    svg = [
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1060 535" '
        'font-family="Segoe UI, sans-serif" fill="#173c35">',
        '<title>Synthetic daily unit sales by product, September to November 2026</title>',
        '<rect width="1060" height="535" rx="18" fill="#f6faf8"/>',
        '<text x="32" y="40" font-size="23" font-weight="bold">Daily units sold · Synthetic data</text>',
        '<text x="32" y="68" font-size="15">1 Sep – 29 Nov 2026</text>',
    ]
    colors = {"closed": "#687c8d", "missing": "#b52f60", "stockout": "#c57900"}
    for i, (reason, color) in enumerate(colors.items()):
        x = 320 + 130 * i
        svg.append(f'<circle cx="{x}" cy="63" r="5" fill="{color}"/>')
        svg.append(f'<text x="{x+12}" y="68" font-size="15">{reason.title()}</text>')

    for first, count, label, fill in [(0, 62, "Train", "#e8f2ed"),
                                      (62, 14, "Validation", "#e5eefb"),
                                      (76, 14, "Test", "#faeed9")]:
        x = 125 + first * 10
        svg.append(f'<rect x="{x}" y="90" width="{count*10}" height="390" fill="{fill}"/>')
        svg.append(f'<text x="{x+12}" y="111" font-size="14" font-weight="bold">{label}</text>')

    for index, code in enumerate(PROFILES):
        bottom = 225 + 120 * index
        svg.append(f'<text x="30" y="{bottom-42}" font-size="18" font-weight="bold">{code}</text>')
        for units in (0, 10, 20):
            y = bottom - 5 * units
            svg.append(f'<text x="117" y="{y+4}" font-size="12" text-anchor="end">{units}</text>')
            svg.append(f'<path d="M125 {y}H1025" stroke="#cad9d3"/>')
        previous = None
        for r in rows:
            if r["product_id"] != code:
                continue
            x = 130 + (r["date"] - START).days * 10
            y = bottom - 5 * (r["units_sold"] or 0)
            reason = r["excluded"]
            if reason in colors:
                if reason == "missing":
                    svg.append(f'<path d="M{x} {bottom-100}V{bottom}" stroke="{colors[reason]}" stroke-dasharray="4 3"/>')
                else:
                    svg.append(f'<circle cx="{x}" cy="{y}" r="4" fill="{colors[reason]}"/>')
                previous = None
            else:
                if previous:
                    svg.append(f'<path d="M{previous} L{x} {y}" stroke="#10644e" stroke-width="2"/>')
                svg.append(f'<circle cx="{x}" cy="{y}" r="2" fill="#10644e"/>')
                previous = f"{x} {y}"
    for i, label in [(0, "1 Sep"), (30, "1 Oct"), (62, "2 Nov"), (76, "16 Nov"), (86, "29 Nov")]:
        svg.append(f'<text x="{125+i*10}" y="508" font-size="14">{label}</text>')
    svg.append("</svg>")
    path.write_text("\n".join(svg) + "\n", encoding="utf-8", newline="\n")
