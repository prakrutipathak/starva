export const today = () => new Date().toISOString().split("T")[0];
export const nowMonth = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};
/** Parse rupee amount from input (strips commas/₹, avoids float drift). */
export function parseMoney(value) {
  const s = String(value ?? "")
    .replace(/[,₹\s]/g, "")
    .trim();
  if (!s) return null;
  if (!/^-?\d+(\.\d{0,2})?$/.test(s)) return null;
  const n = Number(s);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 100) / 100;
}

/** Format DB amount for form fields (8000.00 → "8000"). */
export function formatMoneyInput(n) {
  if (n == null || n === "") return "";
  const v = parseMoney(n);
  if (v == null) return "";
  return Number.isInteger(v) ? String(v) : v.toFixed(2).replace(/\.?0+$/, "");
}

export const fmtCur = (n) => {
  const v = parseMoney(n) ?? 0;
  return "₹" + v.toLocaleString("en-IN", { maximumFractionDigits: 2, minimumFractionDigits: 0 });
};
export const greet = () => {
  const h = new Date().getHours();
  return h < 12 ? "Good Morning" : h < 17 ? "Good Afternoon" : "Good Evening";
};
export const L7 = () =>
  Array.from({ length: 7 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - 6 + i);
    return d.toISOString().split("T")[0];
  });

export function roomOccupancy(tenants, roomId, excludeTenantId = null) {
  return tenants.filter((t) => t.is_active && t.room_id === roomId && t.id !== excludeTenantId).length;
}

export function canAssignRoom(tenants, room, tenantId = null) {
  if (!room) return false;
  const occ = roomOccupancy(tenants, room.id, tenantId);
  return occ < room.sharing_capacity;
}

export function dueDateForMonth(month, dueDay = 5) {
  const d = Math.min(Math.max(1, parseInt(dueDay, 10) || 5), 28);
  return `${month}-${String(d).padStart(2, "0")}`;
}

export function rentReminders(records, cfg) {
  const dueDay = parseInt(cfg.rent_due_day || "5", 10);
  const remindDays = parseInt(cfg.reminder_days || "3", 10);
  const now = new Date();
  const month = nowMonth();
  return records
    .filter((r) => r.month === month && !r.admin_verified && !r.tenant_paid)
    .map((r) => {
      const due = new Date(dueDateForMonth(month, dueDay) + "T12:00:00");
      const daysLeft = Math.ceil((due - now) / 864e5);
      return { ...r, daysLeft };
    })
    .filter((r) => r.daysLeft <= remindDays);
}

export function upiPayLink(upiId, amount, note) {
  if (!upiId) return null;
  const pa = encodeURIComponent(upiId.trim());
  const am = amount ? `&am=${encodeURIComponent(String(amount))}` : "";
  const tn = note ? `&tn=${encodeURIComponent(note.slice(0, 40))}` : "";
  return `upi://pay?pa=${pa}${am}${tn}&cu=INR`;
}
