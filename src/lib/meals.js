import { sb } from "./api.js";

const SETTINGS_KEY = "tenant_without_food";

let mode = null; // "column" | "settings"
let withoutFoodIds = new Set();

async function loadSettingsIds() {
  try {
    const rows = await sb.get("settings", `select=value&key=eq.${SETTINGS_KEY}`);
    if (!rows.length) return new Set();
    const arr = JSON.parse(rows[0].value);
    return new Set(Array.isArray(arr) ? arr : []);
  } catch {
    return new Set();
  }
}

async function saveSettingsIds(ids) {
  const value = JSON.stringify([...ids]);
  const rows = await sb.get("settings", `select=key&key=eq.${SETTINGS_KEY}`);
  if (rows.length) {
    await sb.patch("settings", `key=eq.${SETTINGS_KEY}`, { value });
  } else {
    await sb.post("settings", { key: SETTINGS_KEY, value });
  }
}

/** Call once at app boot (from initDb). */
export async function initMealPlan() {
  if (mode) return mode;
  try {
    await sb.get("tenants", "select=meals_included&limit=0");
    mode = "column";
  } catch {
    mode = "settings";
    withoutFoodIds = await loadSettingsIds();
  }
  return mode;
}

/** Refresh without-food list from settings (after tenant list load). */
export async function reloadMealPlan() {
  await initMealPlan();
  if (mode === "settings") withoutFoodIds = await loadSettingsIds();
}

export function mealPlanUsesColumn() {
  return mode === "column";
}

/** Tenant takes meals (present/absent). False = without food. */
export function hasMeals(tenant) {
  if (!tenant) return true;
  if (tenant.meals_included === false) return false;
  if (mode === "settings" && withoutFoodIds.has(tenant.id)) return false;
  return true;
}

export function tenantsWithMeals(tenants) {
  return (tenants || []).filter(hasMeals);
}

/** @param {boolean} mealsIncluded false = without food */
export async function setMealPlan(tenantId, mealsIncluded) {
  await initMealPlan();
  if (mode === "column") {
    await sb.patch("tenants", `id=eq.${tenantId}`, { meals_included: mealsIncluded });
  } else {
    if (mealsIncluded) withoutFoodIds.delete(tenantId);
    else withoutFoodIds.add(tenantId);
    await saveSettingsIds(withoutFoodIds);
  }
  if (!mealsIncluded) {
    try {
      await sb.del("attendance", `tenant_id=eq.${tenantId}`);
    } catch {
      /* optional */
    }
  }
}

export function isWithoutFoodFormChecked(tenant) {
  if (!tenant) return false;
  return !hasMeals(tenant);
}
