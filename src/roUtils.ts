import type { RoDetail, RoSummary, VehicleModel } from "./types";

export const CUSTOM_VEHICLE = "Custom (type below)";

export function todayLocal(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** Two-digit tread numerator 0–32, or null if empty. */
export function parseTread32Input(raw: string): number | null {
  const d = raw.replace(/\D/g, "").slice(0, 2);
  if (d === "") return null;
  const n = parseInt(d, 10);
  if (Number.isNaN(n)) return null;
  return Math.min(32, Math.max(0, n));
}

/** Two-digit brake mm 0–99, or null if empty. */
export function parseBrakeMmInput(raw: string): number | null {
  const d = raw.replace(/\D/g, "").slice(0, 2);
  if (d === "") return null;
  const n = parseInt(d, 10);
  if (Number.isNaN(n)) return null;
  return Math.min(99, Math.max(0, n));
}

export function formatSavedAt(iso: string | null | undefined): string {
  if (!iso?.trim()) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.trim();
  return d.toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export function formatShortTimeFromIso(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
}

export function resolveVehicle(
  value: string,
  models: VehicleModel[],
): { vehicleModelId: number | null; vehicleCustom: string } {
  const t = value.trim();
  const exact = models.find((m) => m.label === t);
  if (exact) {
    if (exact.label === CUSTOM_VEHICLE) {
      return { vehicleModelId: exact.id, vehicleCustom: "" };
    }
    return { vehicleModelId: exact.id, vehicleCustom: "" };
  }
  return { vehicleModelId: null, vehicleCustom: t };
}

export function vehicleInputValue(d: RoDetail, models: VehicleModel[]): string {
  const customRow = models.find((m) => m.label === CUSTOM_VEHICLE);
  if (customRow && d.vehicleModelId === customRow.id) {
    return d.vehicleCustom || CUSTOM_VEHICLE;
  }
  if (d.vehicleModelId != null) {
    const m = models.find((x) => x.id === d.vehicleModelId);
    if (m) return m.label;
  }
  return d.vehicleCustom || d.vehicleDisplay || "";
}

export function groupRosByDate<T extends Pick<RoSummary, "workDate">>(ros: T[]): [string, T[]][] {
  const m = new Map<string, T[]>();
  for (const r of ros) {
    const arr = m.get(r.workDate) ?? [];
    arr.push(r);
    m.set(r.workDate, arr);
  }
  return [...m.entries()].sort((a, b) => b[0].localeCompare(a[0]));
}
