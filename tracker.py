#!/usr/bin/env python3
"""
Flat-rate hour tracker for repair orders (RO) and individual jobs.

Examples:
  python tracker.py add --ro 45210 --hours 1.2 --desc "Front pads & rotors"
  python tracker.py day 2026-04-05
  python tracker.py period add --label "PP12" --start 2026-04-01 --end 2026-04-14
  python tracker.py period report --label PP12
  python tracker.py stats --from 2026-04-01 --to 2026-04-14
"""

from __future__ import annotations

import argparse
import sys
from datetime import date, timedelta
from pathlib import Path

from rich.console import Console
from rich.table import Table

import tracker_db as db

console = Console()


def _today() -> date:
    return date.today()


def cmd_add(args: argparse.Namespace) -> None:
    worked = db.parse_iso_date(args.date) if args.date else _today()
    with db.connect(args.db) as conn:
        jid = db.add_job(
            conn,
            ro_number=args.ro,
            hours=args.hours,
            worked_date=worked,
            description=args.desc or "",
        )
    console.print(f"[green]Added job #{jid}[/green] RO [bold]{args.ro}[/bold] — {args.hours} FRH on {worked}")


def cmd_list(args: argparse.Namespace) -> None:
    start = db.parse_iso_date(args.start) if args.start else None
    end = db.parse_iso_date(args.end) if args.end else None
    with db.connect(args.db) as conn:
        rows = db.list_jobs(conn, start=start, end=end, ro=args.ro, limit=args.limit)
    if not rows:
        console.print("No jobs found.")
        return
    table = Table(title="Jobs")
    table.add_column("ID", justify="right")
    table.add_column("Date")
    table.add_column("RO")
    table.add_column("Hours", justify="right")
    table.add_column("Description")
    for r in rows:
        table.add_row(
            str(r["id"]),
            r["worked_date"],
            r["ro_number"],
            f"{r['hours']:.2f}",
            r["description"] or "—",
        )
    console.print(table)


def cmd_delete(args: argparse.Namespace) -> None:
    with db.connect(args.db) as conn:
        ok = db.delete_job(conn, args.id)
    if ok:
        console.print(f"[green]Deleted job #{args.id}[/green]")
    else:
        console.print(f"[red]No job with id {args.id}[/red]", style="red")
        sys.exit(1)


def cmd_day(args: argparse.Namespace) -> None:
    d = db.parse_iso_date(args.date) if args.date else _today()
    with db.connect(args.db) as conn:
        total = db.hours_in_range(conn, start=d, end=d)
        rows = db.list_jobs(conn, start=d, end=d, limit=500)
    console.print(f"[bold]{d}[/bold]: [cyan]{total:.2f}[/cyan] FRH across {len(rows)} job(s)\n")
    if rows:
        table = Table()
        table.add_column("ID", justify="right")
        table.add_column("RO")
        table.add_column("Hours", justify="right")
        table.add_column("Description")
        for r in rows:
            table.add_row(str(r["id"]), r["ro_number"], f"{r['hours']:.2f}", r["description"] or "—")
        console.print(table)


def cmd_period_add(args: argparse.Namespace) -> None:
    start = db.parse_iso_date(args.start)
    end = db.parse_iso_date(args.end)
    if end < start:
        console.print("[red]end date must be on or after start date[/red]")
        sys.exit(1)
    with db.connect(args.db) as conn:
        try:
            pid = db.add_pay_period(conn, label=args.label, start=start, end=end)
        except Exception as e:
            if "UNIQUE" in str(e).upper():
                console.print(f"[red]Pay period label already exists: {args.label}[/red]")
                sys.exit(1)
            raise
    console.print(f"[green]Saved pay period #{pid}[/green] {args.label} ({start} → {end})")


def cmd_period_list(_args: argparse.Namespace) -> None:
    with db.connect(_args.db) as conn:
        rows = db.list_pay_periods(conn)
    if not rows:
        console.print("No pay periods saved. Use [bold]period add[/bold].")
        return
    table = Table(title="Pay periods")
    table.add_column("ID", justify="right")
    table.add_column("Label")
    table.add_column("Start")
    table.add_column("End")
    for r in rows:
        table.add_row(str(r["id"]), r["label"], r["start_date"], r["end_date"])
    console.print(table)


def cmd_period_delete(args: argparse.Namespace) -> None:
    with db.connect(args.db) as conn:
        ok = db.delete_pay_period(conn, args.id)
    if ok:
        console.print(f"[green]Deleted pay period #{args.id}[/green]")
    else:
        console.print(f"[red]No pay period with id {args.id}[/red]")
        sys.exit(1)


def _print_stats_block(title: str, s: dict) -> None:
    console.print(f"\n[bold underline]{title}[/bold underline]")
    console.print(f"  Total FRH:        [cyan]{s['total_hours']:.2f}[/cyan]")
    console.print(f"  Jobs logged:      {s['job_count']}")
    console.print(f"  Distinct ROs:     {s['ro_count']}")
    console.print(f"  Days with hours:  {s['days_worked']}")
    console.print(f"  Avg FRH / RO:     {s['avg_hours_per_ro']:.2f}")
    console.print(f"  Avg jobs / RO:    {s['avg_jobs_per_ro']:.2f}")
    console.print(f"  Avg FRH / day:    {s['avg_hours_per_day']:.2f}")
    if s["best_day"]:
        bd, bh = s["best_day"]
        console.print(f"  Best single day:  {bd} ({bh:.2f} FRH)")
    if s["top_ros"]:
        console.print("  Top ROs by FRH:")
        for r in s["top_ros"]:
            console.print(f"    RO {r['ro_number']}: {float(r['h']):.2f} FRH ({int(r['jobs'])} jobs)")


def cmd_period_report(args: argparse.Namespace) -> None:
    with db.connect(args.db) as conn:
        rows = list(conn.execute("SELECT * FROM pay_periods WHERE label = ?", (args.label.strip(),)))
        if not rows:
            console.print(f"[red]Unknown pay period label: {args.label}[/red]")
            sys.exit(1)
        p = rows[0]
        start = db.parse_iso_date(p["start_date"])
        end = db.parse_iso_date(p["end_date"])
        s = db.stats_for_range(conn, start=start, end=end)
        by_day = db.hours_by_day(conn, start=start, end=end)
    console.print(f"[bold]Pay period:[/bold] {p['label']} ({start} → {end})")
    _print_stats_block("Summary", s)
    if by_day:
        table = Table(title="FRH by day")
        table.add_column("Date")
        table.add_column("FRH", justify="right")
        table.add_column("Jobs", justify="right")
        for r in by_day:
            table.add_row(r["d"], f"{float(r['total_hours']):.2f}", str(int(r["job_count"])))
        console.print(table)


def cmd_stats(args: argparse.Namespace) -> None:
    start = db.parse_iso_date(args.start)
    end = db.parse_iso_date(args.end)
    if end < start:
        console.print("[red]--to must be on or after --from[/red]")
        sys.exit(1)
    with db.connect(args.db) as conn:
        s = db.stats_for_range(conn, start=start, end=end)
    _print_stats_block(f"Stats {start} → {end}", s)


def cmd_week(args: argparse.Namespace) -> None:
    """Report current ISO week (Mon-Sun) or a specific week offset."""
    today = _today()
    if args.date:
        anchor = db.parse_iso_date(args.date)
    else:
        anchor = today
    # Monday of week containing anchor
    monday = anchor - timedelta(days=anchor.weekday())
    sunday = monday + timedelta(days=6)
    with db.connect(args.db) as conn:
        s = db.stats_for_range(conn, start=monday, end=sunday)
    _print_stats_block(f"Week {monday} → {sunday}", s)


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description="Flat-rate RO / job hour tracker")
    p.add_argument(
        "--db",
        type=Path,
        default=None,
        help=f"SQLite database path (default: {db.default_db_path()})",
    )
    sub = p.add_subparsers(dest="command", required=True)

    a = sub.add_parser("add", help="Log a job line (hours on an RO)")
    a.add_argument("--ro", required=True, help="Repair order number")
    a.add_argument("--hours", type=float, required=True, help="Flat-rate hours for this job")
    a.add_argument("--date", help="Work date YYYY-MM-DD (default: today)")
    a.add_argument("--desc", "-d", default="", help="Job description / op code note")
    a.set_defaults(func=cmd_add)

    l = sub.add_parser("list", help="List jobs")
    l.add_argument("--start", help="From date YYYY-MM-DD")
    l.add_argument("--end", help="To date YYYY-MM-DD")
    l.add_argument("--ro", help="Filter by RO number")
    l.add_argument("--limit", type=int, default=200)
    l.set_defaults(func=cmd_list)

    d = sub.add_parser("delete", help="Delete a job by id (from list)")
    d.add_argument("id", type=int)
    d.set_defaults(func=cmd_delete)

    day = sub.add_parser("day", help="Summary for one calendar day")
    day.add_argument("date", nargs="?", help="YYYY-MM-DD (default: today)")
    day.set_defaults(func=cmd_day)

    w = sub.add_parser("week", help="Summary for ISO week (Mon-Sun)")
    w.add_argument("--date", help="Any date in that week YYYY-MM-DD (default: today)")
    w.set_defaults(func=cmd_week)

    st = sub.add_parser("stats", help="Metrics for a date range")
    st.add_argument("--from", dest="start", required=True)
    st.add_argument("--to", dest="end", required=True)
    st.set_defaults(func=cmd_stats)

    pp = sub.add_parser("period", help="Pay periods")
    pps = pp.add_subparsers(dest="p_cmd", required=True)

    pa = pps.add_parser("add", help="Save a pay period window")
    pa.add_argument("--label", required=True, help="Short name, e.g. PP12")
    pa.add_argument("--start", required=True)
    pa.add_argument("--end", required=True)
    pa.set_defaults(func=cmd_period_add)

    pl = pps.add_parser("list", help="List saved pay periods")
    pl.set_defaults(func=cmd_period_list)

    pd = pps.add_parser("delete", help="Delete a pay period by id")
    pd.add_argument("id", type=int)
    pd.set_defaults(func=cmd_period_delete)

    pr = pps.add_parser("report", help="Full report for a saved pay period")
    pr.add_argument("--label", required=True)
    pr.set_defaults(func=cmd_period_report)

    return p


def main() -> None:
    parser = build_parser()
    args = parser.parse_args()
    args.func(args)


if __name__ == "__main__":
    main()
