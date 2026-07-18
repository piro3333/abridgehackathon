import React, { useEffect, useState } from "react";
import "./ehr.css";

const NAV = [
  "Chart Review",
  "Results Review",
  "Notes",
  "Orders",
  "Medications",
  "Problem List",
  "Media / Scanned",
  "Immunizations",
  "Flowsheets",
  "Referrals",
  "Billing",
];

export default function EhrPage({ onLaunch }) {
  const [data, setData] = useState(null);
  const [filter, setFilter] = useState("All");

  useEffect(() => {
    fetch("/api/ehr-chart").then((r) => r.json()).then(setData);
  }, []);

  if (!data) return <div className="ehr-loading">Loading chart…</div>;
  const { patient, orders, documents } = data;

  const filtered = orders.filter((o) => {
    if (filter === "All") return true;
    if (filter === "Active") return o.status === "Active";
    return o.status !== "Active";
  });
  const activeCount = orders.filter((o) => o.status === "Active").length;

  return (
    <div className="ehr">
      {/* Top chrome */}
      <div className="ehr-topbar">
        <span className="ehr-logo">◧ MERIDIAN<span>EHR</span></span>
        <span className="ehr-env">PRD</span>
        <span className="ehr-crumb">Lakeview Primary Care › Schedule › Patient Chart</span>
        <span className="ehr-user">Reyes, Alan DO · Sign out</span>
      </div>

      {/* Patient banner */}
      <div className="ehr-banner">
        <div className="ehr-avatar">IH</div>
        <div className="ehr-banner-main">
          <div className="ehr-pt-name">HOWELL, ISREAL DELBERT</div>
          <div className="ehr-pt-meta">
            85 y.o. Male · DOB: 03/20/1939 · MRN: 004-72-9918 · Medicare A/B
          </div>
        </div>
        <div className="ehr-banner-col">
          <div><b>Allergies:</b> NKDA</div>
          <div><b>PCP:</b> Reyes, Alan DO</div>
        </div>
        <div className="ehr-banner-col">
          <div><b>Code status:</b> Full</div>
          <div><b>Last visit:</b> 10/07/2024 — Annual physical</div>
        </div>
        <div className="ehr-banner-alert">
          ⚠ 3 unfiled outside documents
        </div>
      </div>

      <div className="ehr-body">
        {/* Left nav */}
        <nav className="ehr-nav">
          {NAV.map((n) => (
            <div key={n} className={`ehr-nav-item ${n === "Medications" ? "active" : ""}`}>
              {n}
              {n === "Media / Scanned" && <span className="ehr-nav-badge">3</span>}
            </div>
          ))}
        </nav>

        {/* Main */}
        <main className="ehr-main">
          <div className="ehr-main-head">
            <h2>Medications</h2>
            <div className="ehr-filters">
              {["All", "Active", "Historical"].map((f) => (
                <button
                  key={f}
                  className={`ehr-filter ${filter === f ? "on" : ""}`}
                  onClick={() => setFilter(f)}
                >
                  {f} {f === "All" ? `(${orders.length})` : f === "Active" ? `(${activeCount})` : `(${orders.length - activeCount})`}
                </button>
              ))}
              <span className="ehr-recon-note">Last reconciliation: 10/07/2024 (Reyes) — 3 outside documents received since</span>
            </div>
          </div>

          <table className="ehr-table">
            <thead>
              <tr>
                <th>Medication</th>
                <th>Sig</th>
                <th>Status</th>
                <th>Start</th>
                <th>End</th>
                <th>Last refill</th>
                <th>Prescriber</th>
                <th>Source</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((o, i) => (
                <tr key={i} className={`ehr-row st-${o.status.toLowerCase()} ${o.source.includes("not reconciled") ? "unrecon" : ""}`}>
                  <td className="ehr-med">{o.medication}</td>
                  <td className="ehr-sig">{o.sig}</td>
                  <td>
                    <span className={`ehr-status st-${o.status.toLowerCase()}`}>{o.status}</span>
                  </td>
                  <td>{o.start}</td>
                  <td>{o.end || "—"}</td>
                  <td>{o.lastRefill}</td>
                  <td>{o.prescriber}</td>
                  <td className={o.source.includes("not reconciled") ? "ehr-src-warn" : ""}>{o.source}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="ehr-docs">
            <h3>Media / Scanned documents — unfiled</h3>
            {documents.map((d, i) => (
              <div className="ehr-doc" key={i}>
                <span className="ehr-doc-icon">🗎</span>
                <span className="ehr-doc-date">{d.date}</span>
                <span className="ehr-doc-title">{d.title}</span>
                <span className="ehr-doc-status">{d.status}</span>
              </div>
            ))}
          </div>
        </main>

        {/* Right rail: SMART apps */}
        <aside className="ehr-rail">
          <div className="ehr-rail-title">SmartApps</div>
          <button className="smart-tile featured" onClick={onLaunch}>
            <div className="smart-tile-badge">SMART on FHIR</div>
            <div className="smart-tile-name">◆ Ownership Ledger</div>
            <div className="smart-tile-desc">
              Medication ownership reconciliation across outside prescribers
            </div>
            <div className="smart-tile-cta">Launch with patient context ▸</div>
          </button>
          <div className="smart-tile disabled">
            <div className="smart-tile-name">ASCVD Risk Estimator</div>
            <div className="smart-tile-desc">10-year risk calculator</div>
          </div>
          <div className="smart-tile disabled">
            <div className="smart-tile-name">Growth Charts</div>
            <div className="smart-tile-desc">Pediatric percentile plotting</div>
          </div>
          <div className="smart-tile disabled">
            <div className="smart-tile-name">Immunization Forecast</div>
            <div className="smart-tile-desc">CDC schedule lookup</div>
          </div>
        </aside>
      </div>
    </div>
  );
}
