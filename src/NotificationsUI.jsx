import { useState, useEffect, useCallback } from "react";
import { sb } from "./lib/api.js";
import {
  fetchNotifications,
  countUnread,
  markRead,
  markAllRead,
  sendNotifications,
  notifyRentPending,
  summarizeSmsResult,
  notificationsSetupHint,
} from "./lib/notifications.js";
import { normalizePhone } from "./lib/sms.js";
import { nowMonth } from "./lib/utils.js";

const T = {
  bg: "#07111f",
  s1: "#0d1f38",
  border: "#1a3366",
  acc: "#f97316",
  tx: "#dce7f7",
  mu: "#5e7aab",
  gr: "#10b981",
  gD: "rgba(16,185,129,0.12)",
  re: "#ef4444",
  aD: "rgba(249,249,115,22,0.12)",
};

const Box = ({ children, sx = {} }) => (
  <div style={{ background: T.s1, border: `1px solid ${T.border}`, borderRadius: 12, padding: 16, ...sx }}>
    {children}
  </div>
);

function toastMsg(m, t = "ok") {
  window.dispatchEvent(new CustomEvent("sl-toast", { detail: { m, t } }));
}

function reportSmsResult(result, emptyLabel) {
  const summary = summarizeSmsResult(result);
  if (result.sent > 0) toastMsg(summary, "ok");
  else if (!emptyLabel) toastMsg(summary, result.failed.length ? "err" : "info");
  else toastMsg(emptyLabel, "info");
  if (result.failed.length > 0) {
    const names = result.failed.slice(0, 3).map((f) => `${f.name}: ${f.reason}`).join("; ");
    toastMsg(
      result.failed.length > 3 ? `${names} (+${result.failed.length - 3} more)` : names,
      "err"
    );
  }
}

export function OwnerNotifications({ tenantsTbl, tenantsQ }) {
  const [tenants, setTenants] = useState([]);
  const [target, setTarget] = useState("all");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [month, setMonth] = useState(nowMonth());
  const [busy, setBusy] = useState(false);

  const withPhone = tenants.filter((t) => normalizePhone(t.phone));

  useEffect(() => {
    sb.get(tenantsTbl(), `${tenantsQ("is_active=eq.true")}&order=name`)
      .then(setTenants)
      .catch((ex) => toastMsg(ex.message, "err"));
  }, [tenantsTbl, tenantsQ]);

  const errMsg = (ex) =>
    ex.message?.includes("SMS service not deployed") || ex.message?.includes("send-sms")
      ? notificationsSetupHint()
      : ex.message;

  const send = async () => {
    if (!title.trim() || !body.trim()) {
      toastMsg("Title and message required.", "err");
      return;
    }
    setBusy(true);
    try {
      const ids =
        target === "all" ? withPhone.map((t) => t.id) : target ? [target] : [];
      if (!ids.length) throw new Error("No tenants with a valid mobile number.");
      const result = await sendNotifications({
        tenantIds: ids,
        title: title.trim(),
        body: body.trim(),
      });
      reportSmsResult(result);
      setTitle("");
      setBody("");
    } catch (ex) {
      toastMsg(errMsg(ex), "err");
    }
    setBusy(false);
  };

  const rentPending = async () => {
    setBusy(true);
    try {
      const result = await notifyRentPending(month);
      reportSmsResult(result, "No pending rent for this month.");
    } catch (ex) {
      toastMsg(errMsg(ex), "err");
    }
    setBusy(false);
  };

  return (
    <div className="fa">
      <div style={{ fontFamily: "Syne,sans-serif", fontWeight: 800, fontSize: 22, marginBottom: 18 }}>
        SMS Reminders
      </div>
      <div
        style={{
          background: T.aD,
          border: `1px solid ${T.acc}50`,
          borderRadius: 8,
          padding: "10px 12px",
          fontSize: 12,
          color: T.acc,
          marginBottom: 14,
          lineHeight: 1.5,
        }}
      >
        Reminders are sent as <strong>text messages</strong> to each tenant&apos;s phone (10-digit Indian mobile).
        Configure Twilio / MSG91 / Fast2SMS in Supabase — see README → SMS setup.
      </div>
      {tenants.length > withPhone.length && (
        <div
          style={{
            background: "rgba(239,68,68,0.12)",
            border: "1px solid rgba(239,68,68,0.35)",
            borderRadius: 8,
            padding: "10px 12px",
            fontSize: 12,
            color: "#ef4444",
            marginBottom: 14,
          }}
        >
          {tenants.length - withPhone.length} tenant(s) have no valid phone — add mobile in Tenants tab.
        </div>
      )}
      <Box sx={{ marginBottom: 16 }}>
        <div style={{ fontWeight: 700, marginBottom: 12 }}>Send SMS</div>
        <label style={{ fontSize: 11, color: T.mu, fontWeight: 700, textTransform: "uppercase" }}>To</label>
        <select
          value={target}
          onChange={(e) => setTarget(e.target.value)}
          style={{
            width: "100%",
            padding: "9px 13px",
            background: T.bg,
            border: `1px solid ${T.border}`,
            borderRadius: 8,
            color: T.tx,
            fontSize: 14,
            marginBottom: 12,
            marginTop: 4,
          }}
        >
          <option value="all">All tenants with phone ({withPhone.length})</option>
          {tenants.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name} ({t.phone || "no phone"})
            </option>
          ))}
        </select>
        <label style={{ fontSize: 11, color: T.mu, fontWeight: 700, textTransform: "uppercase" }}>Title</label>
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="e.g. Water supply off tomorrow"
          style={{
            width: "100%",
            padding: "9px 13px",
            background: T.bg,
            border: `1px solid ${T.border}`,
            borderRadius: 8,
            color: T.tx,
            marginBottom: 12,
            marginTop: 4,
          }}
        />
        <label style={{ fontSize: 11, color: T.mu, fontWeight: 700, textTransform: "uppercase" }}>Message</label>
        <textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          rows={4}
          placeholder="SMS text to tenant…"
          style={{
            width: "100%",
            padding: "9px 13px",
            background: T.bg,
            border: `1px solid ${T.border}`,
            borderRadius: 8,
            color: T.tx,
            marginBottom: 14,
            marginTop: 4,
            resize: "vertical",
          }}
        />
        <button
          type="button"
          disabled={busy}
          onClick={send}
          style={{
            width: "100%",
            padding: "10px 18px",
            background: T.acc,
            color: "#fff",
            border: "none",
            borderRadius: 8,
            fontWeight: 700,
            cursor: busy ? "wait" : "pointer",
          }}
        >
          {busy ? "Sending SMS…" : "Send SMS"}
        </button>
      </Box>
      <Box>
        <div style={{ fontWeight: 700, marginBottom: 8 }}>Rent pending SMS</div>
        <p style={{ fontSize: 13, color: T.mu, marginBottom: 12 }}>
          Text all tenants with unpaid rent for the selected month.
        </p>
        <input
          type="month"
          value={month}
          onChange={(e) => setMonth(e.target.value)}
          style={{
            padding: "8px 12px",
            background: T.bg,
            border: `1px solid ${T.border}`,
            borderRadius: 8,
            color: T.tx,
            marginBottom: 12,
            width: "100%",
          }}
        />
        <button
          type="button"
          disabled={busy}
          onClick={rentPending}
          style={{
            width: "100%",
            padding: "10px 18px",
            background: "#d97706",
            color: "#fff",
            border: "none",
            borderRadius: 8,
            fontWeight: 700,
            cursor: busy ? "wait" : "pointer",
          }}
        >
          SMS rent pending
        </button>
      </Box>
    </div>
  );
}

export function TenantNotificationBell({ tenantId }) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState([]);
  const [unread, setUnread] = useState(0);
  const [loadErr, setLoadErr] = useState("");

  const load = useCallback(async () => {
    if (!tenantId) return;
    try {
      const [list, n] = await Promise.all([fetchNotifications(tenantId), countUnread(tenantId)]);
      setItems(list);
      setUnread(n);
      setLoadErr("");
    } catch (ex) {
      setLoadErr(ex.message || "Could not load messages.");
    }
  }, [tenantId]);

  useEffect(() => {
    load();
    const t = setInterval(load, 30000);
    return () => clearInterval(t);
  }, [load]);

  const openList = async () => {
    setOpen(true);
    await load();
  };

  const onRead = async (id) => {
    await markRead(id);
    load();
  };

  const readAll = async () => {
    await markAllRead(tenantId);
    load();
  };

  return (
    <>
      <button
        type="button"
        onClick={openList}
        aria-label="Messages"
        style={{
          position: "relative",
          background: T.aD,
          border: `1px solid ${T.acc}40`,
          borderRadius: 8,
          padding: "6px 12px",
          color: T.acc,
          fontWeight: 700,
          cursor: "pointer",
          fontSize: 13,
        }}
      >
        📱 SMS log
        {unread > 0 && (
          <span
            style={{
              position: "absolute",
              top: -6,
              right: -6,
              background: "#ef4444",
              color: "#fff",
              fontSize: 10,
              fontWeight: 800,
              borderRadius: 10,
              padding: "2px 6px",
              minWidth: 18,
            }}
          >
            {unread}
          </span>
        )}
      </button>
      {open && (
        <div
          onClick={() => setOpen(false)}
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.75)",
            zIndex: 1500,
            display: "flex",
            alignItems: "flex-start",
            justifyContent: "center",
            padding: 16,
            paddingTop: 72,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: T.s1,
              border: `1px solid ${T.border}`,
              borderRadius: 16,
              width: "100%",
              maxWidth: 420,
              maxHeight: "80vh",
              overflow: "auto",
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                padding: "14px 16px",
                borderBottom: `1px solid ${T.border}`,
              }}
            >
              <span style={{ fontFamily: "Syne,sans-serif", fontWeight: 800 }}>Message history</span>
              <div style={{ display: "flex", gap: 8 }}>
                {unread > 0 && (
                  <button
                    type="button"
                    onClick={readAll}
                    style={{ background: "none", border: "none", color: T.acc, fontSize: 12, cursor: "pointer" }}
                  >
                    Mark all read
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  style={{ background: "none", border: "none", color: T.mu, fontSize: 22, cursor: "pointer" }}
                >
                  ×
                </button>
              </div>
            </div>
            {loadErr ? (
              <div style={{ padding: 24, color: "#ef4444", textAlign: "center", fontSize: 13 }}>{loadErr}</div>
            ) : items.length === 0 ? (
              <div style={{ padding: 24, color: T.mu, textAlign: "center" }}>No messages yet.</div>
            ) : (
              items.map((n) => (
                <div
                  key={n.id}
                  onClick={() => !n.read_at && onRead(n.id)}
                  style={{
                    padding: "12px 16px",
                    borderBottom: `1px solid ${T.border}30`,
                    background: n.read_at ? "transparent" : T.aD,
                    cursor: "pointer",
                  }}
                >
                  <div style={{ fontWeight: 700, fontSize: 14 }}>{n.title}</div>
                  <div style={{ fontSize: 13, color: T.mu, marginTop: 4, lineHeight: 1.5 }}>{n.body}</div>
                  <div style={{ fontSize: 10, color: T.mu, marginTop: 6 }}>
                    {new Date(n.created_at).toLocaleString("en-IN")}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </>
  );
}
