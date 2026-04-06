import { invoke } from "@tauri-apps/api/core";
import type {
  ClockStatus,
  JobType,
  MetricsDetail,
  MetricsFilter,
  PayPeriod,
  RoDetail,
  RoSearchHit,
  RoSummary,
  SettingsDto,
  StoryDto,
  Totals,
  VehicleModel,
} from "./types";

export async function getCurrentPeriod(today: string): Promise<PayPeriod | null> {
  return invoke("get_current_period", { today });
}

export async function listPayPeriods(): Promise<PayPeriod[]> {
  return invoke("list_pay_periods");
}

export async function listJobTypes(): Promise<JobType[]> {
  return invoke("list_job_types");
}

export async function addJobType(
  label: string,
  defaultHours: number,
): Promise<number> {
  return invoke("add_job_type", { label, defaultHours });
}

export async function deleteJobType(id: number): Promise<void> {
  return invoke("delete_job_type", { id });
}

export async function updateJobTypeDefaultHours(
  id: number,
  defaultHours: number,
): Promise<void> {
  return invoke("update_job_type_default_hours", { id, defaultHours });
}

export async function listVehicleModels(): Promise<VehicleModel[]> {
  return invoke("list_vehicle_models");
}

export async function listRosInPeriod(periodId: number): Promise<RoSummary[]> {
  return invoke("list_ros_in_period", { periodId });
}

export async function searchRos(query: string): Promise<RoSearchHit[]> {
  return invoke("search_ros", { query });
}

export async function getRo(roId: number): Promise<RoDetail> {
  return invoke("get_ro", { roId });
}

export async function createRo(
  roNumber: string,
  workDate: string,
  notes: string,
  vehicleModelId: number | null,
  vehicleCustom: string,
): Promise<number> {
  return invoke("create_ro", {
    roNumber,
    workDate,
    notes,
    vehicleModelId,
    vehicleCustom,
  });
}

export type RoUpdatePayload = {
  id: number;
  roNumber: string;
  workDate: string;
  notes: string;
  vehicleModelId: number | null;
  vehicleCustom: string;
  treadDepth1: number | null;
  treadDepth2: number | null;
  treadDepth3: number | null;
  treadDepth4: number | null;
  brakeMm1: number | null;
  brakeMm2: number | null;
};

/** Build API payload from the current RO detail (optionally override header fields). */
export function roDetailToUpdatePayload(
  d: RoDetail,
  overrides: Partial<
    Pick<
      RoDetail,
      | "roNumber"
      | "workDate"
      | "notes"
      | "vehicleModelId"
      | "vehicleCustom"
      | "treadDepth1"
      | "treadDepth2"
      | "treadDepth3"
      | "treadDepth4"
      | "brakeMm1"
      | "brakeMm2"
    >
  > = {},
): RoUpdatePayload {
  return {
    id: d.id,
    roNumber: overrides.roNumber ?? d.roNumber,
    workDate: overrides.workDate ?? d.workDate,
    notes: overrides.notes ?? d.notes,
    vehicleModelId:
      overrides.vehicleModelId !== undefined ? overrides.vehicleModelId : d.vehicleModelId,
    vehicleCustom:
      overrides.vehicleCustom !== undefined ? overrides.vehicleCustom : d.vehicleCustom,
    treadDepth1: overrides.treadDepth1 !== undefined ? overrides.treadDepth1 : d.treadDepth1,
    treadDepth2: overrides.treadDepth2 !== undefined ? overrides.treadDepth2 : d.treadDepth2,
    treadDepth3: overrides.treadDepth3 !== undefined ? overrides.treadDepth3 : d.treadDepth3,
    treadDepth4: overrides.treadDepth4 !== undefined ? overrides.treadDepth4 : d.treadDepth4,
    brakeMm1: overrides.brakeMm1 !== undefined ? overrides.brakeMm1 : d.brakeMm1,
    brakeMm2: overrides.brakeMm2 !== undefined ? overrides.brakeMm2 : d.brakeMm2,
  };
}

export async function updateRo(payload: RoUpdatePayload): Promise<void> {
  return invoke("update_ro", payload);
}

export async function deleteRo(id: number): Promise<void> {
  return invoke("delete_ro", { id });
}

export async function addRoLine(
  roId: number,
  jobTypeId: number | null,
  description: string,
  hours: number,
): Promise<number> {
  return invoke("add_ro_line", { roId, jobTypeId, description, hours });
}

export async function updateRoLine(
  id: number,
  jobTypeId: number | null,
  description: string,
  hours: number,
  sortOrder: number,
): Promise<void> {
  return invoke("update_ro_line", {
    id,
    jobTypeId,
    description,
    hours,
    sortOrder,
  });
}

export async function deleteRoLine(id: number): Promise<void> {
  return invoke("delete_ro_line", { id });
}

export async function getTotals(periodId: number, today: string): Promise<Totals> {
  return invoke("get_totals", { periodId, today });
}

export async function getMetrics(
  filter: MetricsFilter,
  anchorDate: string,
): Promise<MetricsDetail> {
  return invoke("get_metrics", { filter, anchorDate });
}

export async function getSettings(): Promise<SettingsDto> {
  return invoke("get_settings");
}

export async function saveSettings(s: SettingsDto): Promise<void> {
  return invoke("save_settings", { s });
}

export async function getStory(jobTypeId: number): Promise<StoryDto> {
  return invoke("get_story", { jobTypeId });
}

export async function saveStory(story: StoryDto): Promise<void> {
  return invoke("save_story", { story });
}

export async function punchIn(): Promise<number> {
  return invoke("punch_in");
}

export async function punchOut(): Promise<void> {
  return invoke("punch_out");
}

export async function startBreak(): Promise<number> {
  return invoke("start_break");
}

export async function endBreak(): Promise<void> {
  return invoke("end_break");
}

export async function getClockStatus(): Promise<ClockStatus> {
  return invoke("get_clock_status");
}

export async function resetTodayActualTime(): Promise<void> {
  return invoke("reset_today_actual_time");
}
