#!/usr/bin/env python3
"""
Flat-rate hour tracker — desktop app (no command line needed).
Double-click Start-Tracker.bat or run: python tracker_gui.py
"""

from __future__ import annotations

import csv
import sqlite3
import sys
import tkinter as tk
import tkinter.font as tkfont
from datetime import date, timedelta
from tkinter import filedialog, messagebox, ttk

import tracker_db as db

MONTH_NAMES = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
]


def _try_windows_dpi() -> None:
    if sys.platform != "win32":
        return
    try:
        import ctypes

        ctypes.windll.shcore.SetProcessDpiAwareness(1)
    except Exception:
        pass


class DatePicker(ttk.Frame):
    """Simple month / day / year picker (no extra packages)."""

    def __init__(self, master: tk.Misc, *, default: date | None = None, **kw):
        super().__init__(master, **kw)
        self._month = ttk.Combobox(self, width=12, state="readonly", values=MONTH_NAMES)
        self._day = ttk.Spinbox(self, from_=1, to=31, width=4, format="%02.0f")
        self._year = ttk.Spinbox(self, from_=2018, to=2040, width=6, format="%04.0f")
        self._month.grid(row=0, column=0, padx=(0, 6))
        self._day.grid(row=0, column=1, padx=(0, 6))
        self._year.grid(row=0, column=2)
        self.set_date(default or date.today())

    def set_date(self, d: date) -> None:
        self._month.current(d.month - 1)
        self._day.delete(0, tk.END)
        self._day.insert(0, str(d.day))
        self._year.delete(0, tk.END)
        self._year.insert(0, str(d.year))

    def get_date(self) -> date:
        m = self._month.current() + 1
        y = int(self._year.get())
        day = int(self._day.get())
        # Clamp invalid days (e.g. Feb 31 -> last valid day in month)
        import calendar

        last = calendar.monthrange(y, m)[1]
        if day > last:
            day = last
        return date(y, m, day)


class TrackerApp(tk.Tk):
    def __init__(self) -> None:
        super().__init__()
        _try_windows_dpi()
        self.title("Flat Rate Hour Tracker")
        self.minsize(880, 640)
        self.geometry("960x720")

        self._db_path = db.default_db_path()
        self._status = tk.StringVar(value="")

        base = tkfont.nametofont("TkDefaultFont")
        base.configure(size=10)
        tkfont.nametofont("TkTextFont").configure(size=10)

        self._build_menu()
        self._build_ui()
        self._refresh_all()

    def _build_menu(self) -> None:
        menubar = tk.Menu(self)
        file_m = tk.Menu(menubar, tearoff=0)
        file_m.add_command(label="Export all jobs to CSV…", command=self._export_csv)
        file_m.add_command(label="Open folder with my data", command=self._open_data_folder)
        file_m.add_separator()
        file_m.add_command(label="Exit", command=self.destroy)
        menubar.add_cascade(label="File", menu=file_m)

        help_m = tk.Menu(menubar, tearoff=0)
        help_m.add_command(label="About", command=self._about)
        menubar.add_cascade(label="Help", menu=help_m)
        self.config(menu=menubar)

    def _open_data_folder(self) -> None:
        try:
            import subprocess

            path = self._db_path.parent
            subprocess.Popen(f'explorer "{path}"', shell=True)
        except Exception as e:
            messagebox.showerror("Open folder", str(e))

    def _about(self) -> None:
        messagebox.showinfo(
            "About",
            "Flat Rate Hour Tracker\n\n"
            "Log each job line under an RO. Your data is saved in:\n"
            f"{self._db_path}\n\n"
            "Back up that file to keep your history safe.",
        )

    def _export_csv(self) -> None:
        path = filedialog.asksaveasfilename(
            defaultextension=".csv",
            filetypes=[("CSV", "*.csv"), ("All", "*.*")],
            title="Export jobs",
        )
        if not path:
            return
        try:
            with db.connect(self._db_path) as conn:
                rows = conn.execute(
                    "SELECT id, worked_date, ro_number, hours, description, created_at "
                    "FROM jobs ORDER BY worked_date, id"
                )
                with open(path, "w", newline="", encoding="utf-8") as f:
                    w = csv.writer(f)
                    w.writerow(["id", "worked_date", "ro_number", "hours", "description", "created_at"])
                    for r in rows:
                        w.writerow([r["id"], r["worked_date"], r["ro_number"], r["hours"], r["description"], r["created_at"]])
            messagebox.showinfo("Export", f"Saved:\n{path}")
        except Exception as e:
            messagebox.showerror("Export failed", str(e))

    def _build_ui(self) -> None:
        nb = ttk.Notebook(self)
        nb.pack(fill=tk.BOTH, expand=True, padx=10, pady=10)

        self._tab_dashboard = ttk.Frame(nb, padding=12)
        self._tab_log = ttk.Frame(nb, padding=12)
        self._tab_history = ttk.Frame(nb, padding=12)
        self._tab_periods = ttk.Frame(nb, padding=12)
        self._tab_custom = ttk.Frame(nb, padding=12)

        nb.add(self._tab_dashboard, text="Dashboard")
        nb.add(self._tab_log, text="Log hours")
        nb.add(self._tab_history, text="Job history")
        nb.add(self._tab_periods, text="Pay periods")
        nb.add(self._tab_custom, text="Custom report")

        self._build_dashboard(self._tab_dashboard)
        self._build_log(self._tab_log)
        self._build_history(self._tab_history)
        self._build_periods(self._tab_periods)
        self._build_custom(self._tab_custom)

        bar = ttk.Label(self, textvariable=self._status, relief=tk.SUNKEN, anchor=tk.W)
        bar.pack(fill=tk.X, side=tk.BOTTOM)

    # --- Dashboard ---
    def _build_dashboard(self, root: ttk.Frame) -> None:
        f = ttk.LabelFrame(root, text="At a glance", padding=10)
        f.pack(fill=tk.X)
        self._dash_today = tk.StringVar(value="—")
        self._dash_week = tk.StringVar(value="—")
        self._dash_week_range = tk.StringVar(value="")
        ttk.Label(f, textvariable=self._dash_today, font=("", 12, "bold")).grid(row=0, column=0, sticky=tk.W)
        ttk.Label(f, textvariable=self._dash_week_range, foreground="#444").grid(row=1, column=0, sticky=tk.W, pady=(4, 0))
        ttk.Label(f, textvariable=self._dash_week, font=("", 12, "bold")).grid(row=2, column=0, sticky=tk.W, pady=(8, 0))
        ttk.Button(f, text="Refresh", command=self._refresh_dashboard).grid(row=0, column=1, rowspan=3, padx=(24, 0), sticky=tk.NE)

        lf = ttk.LabelFrame(root, text="Last 14 days (FRH per day)", padding=8)
        lf.pack(fill=tk.BOTH, expand=True, pady=(16, 0))
        cols = ("date", "hours", "jobs")
        self._dash_tree = ttk.Treeview(lf, columns=cols, show="headings", height=12)
        self._dash_tree.heading("date", text="Date")
        self._dash_tree.heading("hours", text="Flat-rate hours")
        self._dash_tree.heading("jobs", text="Jobs")
        self._dash_tree.column("date", width=120)
        self._dash_tree.column("hours", width=140)
        self._dash_tree.column("jobs", width=80)
        sy = ttk.Scrollbar(lf, orient=tk.VERTICAL, command=self._dash_tree.yview)
        self._dash_tree.configure(yscrollcommand=sy.set)
        self._dash_tree.pack(side=tk.LEFT, fill=tk.BOTH, expand=True)
        sy.pack(side=tk.RIGHT, fill=tk.Y)

    def _refresh_dashboard(self) -> None:
        today = date.today()
        monday = today - timedelta(days=today.weekday())
        sunday = monday + timedelta(days=6)
        with db.connect(self._db_path) as conn:
            t_h = db.hours_in_range(conn, start=today, end=today)
            w_h = db.hours_in_range(conn, start=monday, end=sunday)
            start_hist = today - timedelta(days=13)
            by_day = db.hours_by_day(conn, start=start_hist, end=today)

        self._dash_today.set(f"Today: {t_h:.2f} FRH")
        self._dash_week_range.set(f"This week (Mon–Sun): {monday} → {sunday}")
        self._dash_week.set(f"Week total: {w_h:.2f} FRH")

        for i in self._dash_tree.get_children():
            self._dash_tree.delete(i)
        for r in by_day:
            self._dash_tree.insert(
                "",
                tk.END,
                values=(r["d"], f"{float(r['total_hours']):.2f}", int(r["job_count"])),
            )

    # --- Log ---
    def _build_log(self, root: ttk.Frame) -> None:
        ttk.Label(root, text="Add each job line you flag on an RO (same RO can have many lines).").grid(
            row=0, column=0, columnspan=2, sticky=tk.W, pady=(0, 10)
        )
        ttk.Label(root, text="Repair order (RO) #").grid(row=1, column=0, sticky=tk.W)
        self._log_ro = ttk.Entry(root, width=28)
        self._log_ro.grid(row=1, column=1, sticky=tk.W, pady=4)

        ttk.Label(root, text="Flat-rate hours for this job").grid(row=2, column=0, sticky=tk.W)
        self._log_hours = ttk.Spinbox(root, from_=0.0, to=99.9, increment=0.1, width=10, format="%.1f")
        self._log_hours.grid(row=2, column=1, sticky=tk.W, pady=4)
        self._log_hours.delete(0, tk.END)
        self._log_hours.insert(0, "0.0")

        ttk.Label(root, text="Work date").grid(row=3, column=0, sticky=tk.NW, pady=6)
        df = ttk.Frame(root)
        df.grid(row=3, column=1, sticky=tk.W, pady=6)
        self._log_date = DatePicker(df, default=date.today())
        self._log_date.pack(anchor=tk.W)
        ttk.Button(df, text="Use today", command=lambda: self._log_date.set_date(date.today())).pack(anchor=tk.W, pady=(6, 0))

        ttk.Label(root, text="Job description (optional)").grid(row=4, column=0, sticky=tk.NW)
        self._log_desc = tk.Text(root, width=50, height=4, wrap=tk.WORD)
        self._log_desc.grid(row=4, column=1, sticky=tk.W, pady=4)

        bf = ttk.Frame(root)
        bf.grid(row=5, column=1, sticky=tk.W, pady=12)
        ttk.Button(bf, text="Save job", command=self._on_save_job).pack(side=tk.LEFT)
        ttk.Button(bf, text="Clear form", command=self._clear_log_form).pack(side=tk.LEFT, padx=(10, 0))

    def _clear_log_form(self) -> None:
        self._log_ro.delete(0, tk.END)
        self._log_hours.delete(0, tk.END)
        self._log_hours.insert(0, "0.0")
        self._log_date.set_date(date.today())
        self._log_desc.delete("1.0", tk.END)

    def _on_save_job(self) -> None:
        ro = self._log_ro.get().strip()
        if not ro:
            messagebox.showwarning("Missing RO", "Enter a repair order number.")
            return
        try:
            h = float(self._log_hours.get().replace(",", "."))
        except ValueError:
            messagebox.showwarning("Hours", "Enter a number for hours (e.g. 1.2).")
            return
        if h < 0:
            messagebox.showwarning("Hours", "Hours cannot be negative.")
            return
        try:
            worked = self._log_date.get_date()
        except Exception as e:
            messagebox.showerror("Date", str(e))
            return
        desc = self._log_desc.get("1.0", tk.END).strip()
        try:
            with db.connect(self._db_path) as conn:
                jid = db.add_job(conn, ro_number=ro, hours=h, worked_date=worked, description=desc)
            self._status.set(f"Saved job #{jid}  ·  Data file: {self._db_path.name}")
            messagebox.showinfo("Saved", f"Job saved (#{jid}).\n{h:.2f} FRH on RO {ro}")
            self._clear_log_form()
            self._refresh_all()
        except Exception as e:
            messagebox.showerror("Save failed", str(e))

    # --- History ---
    def _build_history(self, root: ttk.Frame) -> None:
        ff = ttk.LabelFrame(root, text="Filters", padding=8)
        ff.pack(fill=tk.X)
        ttk.Label(ff, text="RO #").grid(row=0, column=0, sticky=tk.W)
        self._hist_ro = ttk.Entry(ff, width=16)
        self._hist_ro.grid(row=0, column=1, padx=6)
        ttk.Label(ff, text="From").grid(row=0, column=2, sticky=tk.W, padx=(12, 0))
        self._hist_from = DatePicker(ff, default=date.today().replace(day=1))
        self._hist_from.grid(row=0, column=3, padx=6)
        ttk.Label(ff, text="To").grid(row=0, column=4, sticky=tk.W, padx=(12, 0))
        self._hist_to = DatePicker(ff, default=date.today())
        self._hist_to.grid(row=0, column=5, padx=6)
        ttk.Button(ff, text="Apply", command=self._refresh_history).grid(row=0, column=6, padx=10)
        ttk.Button(ff, text="Last 90 days", command=self._hist_preset_90).grid(row=0, column=7, padx=(0, 6))
        ttk.Button(ff, text="All dates", command=self._hist_preset_all).grid(row=0, column=8)

        lf = ttk.Frame(root)
        lf.pack(fill=tk.BOTH, expand=True, pady=10)
        cols = ("id", "date", "ro", "hours", "desc")
        self._hist_tree = ttk.Treeview(lf, columns=cols, show="headings", selectmode=tk.BROWSE)
        self._hist_tree.heading("id", text="ID")
        self._hist_tree.heading("date", text="Date")
        self._hist_tree.heading("ro", text="RO")
        self._hist_tree.heading("hours", text="FRH")
        self._hist_tree.heading("desc", text="Description")
        self._hist_tree.column("id", width=50)
        self._hist_tree.column("date", width=100)
        self._hist_tree.column("ro", width=100)
        self._hist_tree.column("hours", width=70)
        self._hist_tree.column("desc", width=420)
        sy = ttk.Scrollbar(lf, orient=tk.VERTICAL, command=self._hist_tree.yview)
        self._hist_tree.configure(yscrollcommand=sy.set)
        self._hist_tree.pack(side=tk.LEFT, fill=tk.BOTH, expand=True)
        sy.pack(side=tk.RIGHT, fill=tk.Y)
        self._hist_tree.bind("<Double-1>", lambda e: self._hist_edit())

        bf = ttk.Frame(root)
        bf.pack(fill=tk.X)
        ttk.Button(bf, text="Edit selected", command=self._hist_edit).pack(side=tk.LEFT)
        ttk.Button(bf, text="Delete selected", command=self._hist_delete).pack(side=tk.LEFT, padx=(10, 0))

    def _hist_preset_90(self) -> None:
        end = date.today()
        start = end - timedelta(days=90)
        self._hist_from.set_date(start)
        self._hist_to.set_date(end)
        self._refresh_history()

    def _hist_preset_all(self) -> None:
        self._hist_from.set_date(date(2018, 1, 1))
        self._hist_to.set_date(date.today())
        self._hist_ro.delete(0, tk.END)
        self._refresh_history()

    def _refresh_history(self) -> None:
        try:
            start = self._hist_from.get_date()
            end = self._hist_to.get_date()
        except Exception as e:
            messagebox.showerror("Date", str(e))
            return
        if end < start:
            messagebox.showwarning("Dates", "“To” must be on or after “From”.")
            return
        ro = self._hist_ro.get().strip() or None
        for i in self._hist_tree.get_children():
            self._hist_tree.delete(i)
        with db.connect(self._db_path) as conn:
            rows = db.list_jobs(conn, start=start, end=end, ro=ro, limit=5000)
        for r in rows:
            self._hist_tree.insert(
                "",
                tk.END,
                iid=str(r["id"]),
                values=(
                    r["id"],
                    r["worked_date"],
                    r["ro_number"],
                    f"{float(r['hours']):.2f}",
                    (r["description"] or "")[:200],
                ),
            )
        self._status.set(f"Showing {len(rows)} job(s)")

    def _hist_selected_id(self) -> int | None:
        sel = self._hist_tree.selection()
        if not sel:
            return None
        return int(sel[0])

    def _hist_delete(self) -> None:
        jid = self._hist_selected_id()
        if jid is None:
            messagebox.showinfo("Delete", "Select a row first.")
            return
        if not messagebox.askyesno("Delete", f"Delete job #{jid}? This cannot be undone."):
            return
        with db.connect(self._db_path) as conn:
            ok = db.delete_job(conn, jid)
        if ok:
            self._refresh_all()
        else:
            messagebox.showerror("Delete", "Could not delete that job.")

    def _hist_edit(self) -> None:
        jid = self._hist_selected_id()
        if jid is None:
            messagebox.showinfo("Edit", "Select a row first (or double-click it).")
            return
        with db.connect(self._db_path) as conn:
            row = db.get_job(conn, jid)
        if not row:
            messagebox.showerror("Edit", "Job not found.")
            return
        win = tk.Toplevel(self)
        win.title(f"Edit job #{jid}")
        win.transient(self)
        win.grab_set()
        worked = date.fromisoformat(row["worked_date"])
        ttk.Label(win, text="RO #").grid(row=0, column=0, sticky=tk.W, padx=10, pady=6)
        e_ro = ttk.Entry(win, width=24)
        e_ro.insert(0, row["ro_number"])
        e_ro.grid(row=0, column=1, sticky=tk.W, padx=10, pady=6)
        ttk.Label(win, text="Hours").grid(row=1, column=0, sticky=tk.W, padx=10, pady=6)
        e_h = ttk.Entry(win, width=10)
        e_h.insert(0, str(row["hours"]))
        e_h.grid(row=1, column=1, sticky=tk.W, padx=10, pady=6)
        ttk.Label(win, text="Work date").grid(row=2, column=0, sticky=tk.NW, padx=10, pady=6)
        dp = DatePicker(win, default=worked)
        dp.grid(row=2, column=1, sticky=tk.W, padx=10, pady=6)
        ttk.Label(win, text="Description").grid(row=3, column=0, sticky=tk.NW, padx=10, pady=6)
        tx = tk.Text(win, width=40, height=4, wrap=tk.WORD)
        tx.grid(row=3, column=1, padx=10, pady=6)
        if row["description"]:
            tx.insert("1.0", row["description"])

        def save() -> None:
            r = e_ro.get().strip()
            if not r:
                messagebox.showwarning("RO", "Enter RO number.", parent=win)
                return
            try:
                h = float(e_h.get().replace(",", "."))
            except ValueError:
                messagebox.showwarning("Hours", "Enter a valid number.", parent=win)
                return
            try:
                d = dp.get_date()
            except Exception as ex:
                messagebox.showerror("Date", str(ex), parent=win)
                return
            desc = tx.get("1.0", tk.END).strip()
            try:
                with db.connect(self._db_path) as conn:
                    db.update_job(conn, jid, ro_number=r, hours=h, worked_date=d, description=desc)
                win.destroy()
                self._refresh_all()
                self._status.set(f"Updated job #{jid}")
            except Exception as ex:
                messagebox.showerror("Save failed", str(ex), parent=win)

        bf = ttk.Frame(win)
        bf.grid(row=4, column=0, columnspan=2, pady=12)
        ttk.Button(bf, text="Save changes", command=save).pack(side=tk.LEFT, padx=5)
        ttk.Button(bf, text="Cancel", command=win.destroy).pack(side=tk.LEFT, padx=5)

    # --- Pay periods ---
    def _build_periods(self, root: ttk.Frame) -> None:
        ttk.Label(
            root,
            text="Save each paycheck window once, then open a full report anytime.",
            wraplength=720,
        ).pack(anchor=tk.W)

        add = ttk.LabelFrame(root, text="Add pay period", padding=8)
        add.pack(fill=tk.X, pady=10)
        ttk.Label(add, text="Label (e.g. PP12)").grid(row=0, column=0, sticky=tk.W)
        self._per_label = ttk.Entry(add, width=20)
        self._per_label.grid(row=0, column=1, sticky=tk.W, padx=8)
        ttk.Label(add, text="Start").grid(row=1, column=0, sticky=tk.W, pady=6)
        self._per_start = DatePicker(add, default=date.today().replace(day=1))
        self._per_start.grid(row=1, column=1, sticky=tk.W, padx=8, pady=6)
        ttk.Label(add, text="End").grid(row=2, column=0, sticky=tk.W)
        self._per_end = DatePicker(add, default=date.today())
        self._per_end.grid(row=2, column=1, sticky=tk.W, padx=8, pady=6)
        ttk.Button(add, text="Save pay period", command=self._period_save).grid(row=3, column=1, sticky=tk.W, pady=8)

        mid = ttk.Frame(root)
        mid.pack(fill=tk.BOTH, expand=True, pady=10)
        ttk.Label(mid, text="Saved pay periods").pack(anchor=tk.W)
        self._per_list = tk.Listbox(mid, height=10, exportselection=False)
        self._per_list.pack(side=tk.LEFT, fill=tk.BOTH, expand=True)
        sb = ttk.Scrollbar(mid, orient=tk.VERTICAL, command=self._per_list.yview)
        self._per_list.configure(yscrollcommand=sb.set)
        sb.pack(side=tk.LEFT, fill=tk.Y)

        rb = ttk.Frame(root)
        rb.pack(fill=tk.X)
        ttk.Button(rb, text="Open report for selected", command=self._period_report).pack(side=tk.LEFT)
        ttk.Button(rb, text="Delete selected", command=self._period_delete).pack(side=tk.LEFT, padx=(10, 0))

        self._period_rows: list[sqlite3.Row] = []

    def _period_refresh_list(self) -> None:
        self._per_list.delete(0, tk.END)
        with db.connect(self._db_path) as conn:
            self._period_rows = db.list_pay_periods(conn)
        for r in self._period_rows:
            self._per_list.insert(tk.END, f"{r['label']}  ·  {r['start_date']} → {r['end_date']}")

    def _period_save(self) -> None:
        label = self._per_label.get().strip()
        if not label:
            messagebox.showwarning("Label", "Enter a short name for this pay period.")
            return
        try:
            s = self._per_start.get_date()
            e = self._per_end.get_date()
        except Exception as ex:
            messagebox.showerror("Date", str(ex))
            return
        if e < s:
            messagebox.showwarning("Dates", "End must be on or after start.")
            return
        try:
            with db.connect(self._db_path) as conn:
                db.add_pay_period(conn, label=label, start=s, end=e)
            self._per_label.delete(0, tk.END)
            self._period_refresh_list()
            messagebox.showinfo("Saved", f"Pay period “{label}” saved.")
        except Exception as ex:
            if "UNIQUE" in str(ex).upper():
                messagebox.showerror("Duplicate", "That label is already used. Pick another name.")
            else:
                messagebox.showerror("Save failed", str(ex))

    def _period_selected(self) -> sqlite3.Row | None:
        sel = self._per_list.curselection()
        if not sel:
            return None
        return self._period_rows[sel[0]]

    def _period_delete(self) -> None:
        row = self._period_selected()
        if not row:
            messagebox.showinfo("Delete", "Select a pay period in the list.")
            return
        if not messagebox.askyesno("Delete", f"Remove pay period “{row['label']}”?"):
            return
        with db.connect(self._db_path) as conn:
            db.delete_pay_period(conn, int(row["id"]))
        self._period_refresh_list()

    def _period_report(self) -> None:
        row = self._period_selected()
        if not row:
            messagebox.showinfo("Report", "Select a pay period in the list.")
            return
        start = date.fromisoformat(row["start_date"])
        end = date.fromisoformat(row["end_date"])
        with db.connect(self._db_path) as conn:
            s = db.stats_for_range(conn, start=start, end=end)
            by_day = db.hours_by_day(conn, start=start, end=end)
        text = self._format_stats(f"Pay period: {row['label']} ({start} → {end})", s, by_day)
        self._show_report_window(f"Report — {row['label']}", text)

    # --- Custom report ---
    def _build_custom(self, root: ttk.Frame) -> None:
        ttk.Label(root, text="Pick any date range for totals and averages.").pack(anchor=tk.W)
        ff = ttk.Frame(root)
        ff.pack(fill=tk.X, pady=10)
        ttk.Label(ff, text="From").grid(row=0, column=0, sticky=tk.W)
        self._cust_from = DatePicker(ff, default=date.today().replace(day=1))
        self._cust_from.grid(row=0, column=1, padx=8)
        ttk.Label(ff, text="To").grid(row=0, column=2, sticky=tk.W, padx=(16, 0))
        self._cust_to = DatePicker(ff, default=date.today())
        self._cust_to.grid(row=0, column=3, padx=8)
        ttk.Button(ff, text="Build report", command=self._custom_report).grid(row=0, column=4, padx=16)

    def _custom_report(self) -> None:
        try:
            start = self._cust_from.get_date()
            end = self._cust_to.get_date()
        except Exception as ex:
            messagebox.showerror("Date", str(ex))
            return
        if end < start:
            messagebox.showwarning("Dates", "“To” must be on or after “From”.")
            return
        with db.connect(self._db_path) as conn:
            s = db.stats_for_range(conn, start=start, end=end)
            by_day = db.hours_by_day(conn, start=start, end=end)
        text = self._format_stats(f"Custom range: {start} → {end}", s, by_day)
        self._show_report_window("Custom report", text)

    def _format_stats(self, title: str, s: dict, by_day: list) -> str:
        lines = [
            title,
            "",
            f"Total flat-rate hours: {s['total_hours']:.2f}",
            f"Jobs logged: {s['job_count']}",
            f"Distinct ROs: {s['ro_count']}",
            f"Days with hours: {s['days_worked']}",
            f"Average FRH per RO: {s['avg_hours_per_ro']:.2f}",
            f"Average jobs per RO: {s['avg_jobs_per_ro']:.2f}",
            f"Average FRH per day (days worked): {s['avg_hours_per_day']:.2f}",
        ]
        if s["best_day"]:
            bd, bh = s["best_day"]
            lines.append(f"Best single day: {bd} ({bh:.2f} FRH)")
        lines.append("")
        lines.append("Top ROs by hours:")
        if s["top_ros"]:
            for r in s["top_ros"]:
                lines.append(f"  RO {r['ro_number']}: {float(r['h']):.2f} FRH ({int(r['jobs'])} jobs)")
        else:
            lines.append("  (none in this range)")
        lines.append("")
        lines.append("FRH by day:")
        if by_day:
            for r in by_day:
                lines.append(f"  {r['d']}: {float(r['total_hours']):.2f} FRH  ({int(r['job_count'])} jobs)")
        else:
            lines.append("  (no entries)")
        return "\n".join(lines)

    def _show_report_window(self, title: str, body: str) -> None:
        win = tk.Toplevel(self)
        win.title(title)
        win.geometry("640x520")
        tx = tk.Text(win, wrap=tk.WORD, padx=10, pady=10)
        tx.pack(fill=tk.BOTH, expand=True)
        tx.insert("1.0", body)
        tx.configure(state=tk.DISABLED)
        ttk.Button(win, text="Close", command=win.destroy).pack(pady=6)

    def _refresh_all(self) -> None:
        self._refresh_dashboard()
        self._refresh_history()
        self._period_refresh_list()
        self._status.set(f"Data file: {self._db_path}")


if __name__ == "__main__":
    app = TrackerApp()
    app.mainloop()
