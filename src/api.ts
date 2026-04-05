import { invoke } from "@tauri-apps/api/core";
import type {
  ClockStatus,
  JobType,
  MetricsDetail,
  MetricsFilter,
  PayPeriod,
  RoDetail,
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

export async function listVehicleModels(): Promise<VehicleModel[]> {
  return invoke("list_vehicle_models");
}

export async function listRosInPeriod(periodId: number): Promise<RoSummary[]> {
  return invoke("list_ros_in_period", { periodId });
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

export async function updateRo(
  id: number,
  roNumber: string,
  workDate: string,
  notes: string,
  vehicleModelId: number | null,
  vehicleCustom: string,
): Promise<void> {
  return invoke("update_ro", {
    id,
    roNumber,
    workDate,
    notes,
    vehicleModelId,
    vehicleCustom,
  });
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

export async function getClockStatus(): Promise<ClockStatus> {
  return invoke("get_clock_status");
}
