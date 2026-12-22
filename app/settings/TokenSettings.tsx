"use client";

import { useEffect, useState } from "react";
import { Check } from "lucide-react";
import {
  EXTRA_TOKENS_MAX_M,
  EXTRA_TOKENS_MIN_M,
  EXTRA_TOKENS_PRICE_PER_M_PKR,
  type TokenShareMode,
} from "@/lib/plans";
import { getAgentShare, tokenPortion, type TokenSharing } from "@/lib/token-shares";

type Overview = {
  status: { fiveHourUsed: number; fiveHourLimit: number; weeklyUsed: number; weeklyLimit: number };
  sharing: TokenSharing;
  extra: { purchased: number; used: number; remaining: number };
  aiLimit: number | null;
  planEndsAt: string | null;
  canEdit: boolean;
};

const MODES: Array<{ id: TokenShareMode; title: string; text: string }> = [
  { id: "shared", title: "One shared pool", text: "All AIs use the same tokens. No limit per AI." },
  { id: "equal", title: "Equal for everyone", text: "Every AI gets the same amount." },
  { id: "max", title: "Limit per AI", text: "No single AI can use more than the part you set." },
  { id: "custom", title: "Set for each AI", text: "You decide how much each AI gets." },
];
const MAX_PRESETS = [20, 30, 40, 50, 60];
const BUY_PRESETS = [1, 2, 5, 10];
const number = (value: number) => value.toLocaleString("en-US");

function Meter({ label, used, limit }: { label: string; used: number; limit: number }) {
  const percent = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0;
  return (
    <div className="token-meter">
      <div><strong>{label}</strong><span>{number(used)} / {number(limit)}</span></div>
      <i><b className={percent >= 90 ? "high" : ""} style={{ width: `${percent}%` }} /></i>
    </div>
  );
}

export default function TokenSettings({ onBuy, onChoosePlan }: { onBuy: (millions: number) => void; onChoosePlan: () => void }) {
  const [data, setData] = useState<Overview | null>(null);
  const [mode, setMode] = useState<TokenShareMode>("shared");
  const [maxPercent, setMaxPercent] = useState("40");
  const [percents, setPercents] = useState<Record<string, string>>({});
  const [buyM, setBuyM] = useState(String(EXTRA_TOKENS_MIN_M));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let active = true;
    fetch("/api/billing/tokens", { cache: "no-store" })
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error);
        return body as Overview;
      })
      .then((overview) => {
        if (!active) return;
        setData(overview);
        setMode(overview.sharing.mode);
        setMaxPercent(String(overview.sharing.maxPercent));
        setPercents(Object.fromEntries(overview.sharing.agents.map((agent) => [agent.id, agent.percent === null ? "" : String(agent.percent)])));
      })
      .catch(() => { if (active) setError("AI token settings could not be loaded. Please refresh the page."); });
    return () => { active = false; };
  }, []);

  if (!data) return error ? <div className="settings-feedback error" role="alert">{error}</div> : <p className="token-hint">Loading…</p>;

  const agents = data.sharing.agents;
  const parsePercent = (value: string | undefined) => (value ? Number(value) : null);
  const total = agents.reduce((sum, agent) => sum + (parsePercent(percents[agent.id]) ?? 0), 0);
  const unset = agents.filter((agent) => !percents[agent.id]).length;
  const draft: TokenSharing = {
    mode,
    maxPercent: Math.min(100, Number(maxPercent) || 0),
    agents: agents.map((agent) => ({ ...agent, percent: parsePercent(percents[agent.id]) })),
  };
  const problem =
    mode === "max" && (Number(maxPercent) < 1 || Number(maxPercent) > 100) ? "Enter a limit from 1% to 100%."
    : mode === "custom" && total > 100 ? `The shares add up to ${total}%. Lower them to 100% or less.`
    : "";

  const millions = Number(buyM);
  const validBuy = Number.isInteger(millions) && millions >= EXTRA_TOKENS_MIN_M && millions <= EXTRA_TOKENS_MAX_M;

  // Digits only, so the fields can never hold a minus sign or a decimal.
  const digits = (value: string, length: number) => value.replace(/\D/g, "").slice(0, length);
  const changed = () => { setSaved(false); setError(""); };

  async function save() {
    setSaving(true);
    changed();
    try {
      const response = await fetch("/api/billing/tokens", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode,
          ...(mode === "max" ? { maxPercent: Number(maxPercent) } : {}),
          ...(mode === "custom" ? { agents: draft.agents.map(({ id, percent }) => ({ id, percent })) } : {}),
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error);
      setSaved(true);
    } catch (reason) {
      setError((reason instanceof Error && reason.message) || "AI token settings could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="token-settings">
      <div className="settings-card">
        <Meter label="5-hour tokens" used={data.status.fiveHourUsed} limit={data.status.fiveHourLimit} />
        <Meter label="Weekly tokens" used={data.status.weeklyUsed} limit={data.status.weeklyLimit} />
        {data.extra.purchased > 0 && <Meter label="Extra tokens" used={data.extra.used} limit={data.extra.purchased} />}
        <p className="token-hint">1 word written by an AI = 1 token. Messages from people are free.</p>
      </div>

      <div className="settings-card">
        <h3>How should your AIs share tokens?</h3>
        <fieldset className="token-modes" aria-label="Token sharing" disabled={!data.canEdit}>
          {MODES.map((item) => (
            <label key={item.id} className={mode === item.id ? "selected" : ""}>
              <input type="radio" name="token-mode" checked={mode === item.id} onChange={() => { setMode(item.id); changed(); }} />
              <span><strong>{item.title}</strong><small>{item.text}</small></span>
            </label>
          ))}
        </fieldset>

        {mode === "max" && (
          <div className="token-row">
            <span>One AI can use up to</span>
            {MAX_PRESETS.map((value) => (
              <button type="button" key={value} disabled={!data.canEdit} className={Number(maxPercent) === value ? "chip selected" : "chip"} onClick={() => { setMaxPercent(String(value)); changed(); }}>{value}%</button>
            ))}
            <label className="token-input">
              <input inputMode="numeric" aria-label="Limit per AI in percent" disabled={!data.canEdit} value={maxPercent} onChange={(event) => { setMaxPercent(digits(event.target.value, 3)); changed(); }} />
              <span>%</span>
            </label>
          </div>
        )}

        {mode === "custom" && agents.length > 0 && (
          <div className="token-row spread">
            <span className={total > 100 ? "token-warning" : ""}>
              <strong>{total}% of 100% given.</strong>{" "}
              {total <= 100 && unset > 0 && (total === 100
                ? `${unset} AI${unset === 1 ? " has" : "s have"} no tokens.`
                : `${unset} empty AI${unset === 1 ? " uses" : "s share"} the other ${100 - total}%.`)}
            </span>
            {data.canEdit && agents.length <= 100 && (
              <button type="button" className="chip" onClick={() => { setPercents(Object.fromEntries(agents.map((agent) => [agent.id, String(Math.floor(100 / agents.length))]))); changed(); }}>Split equally</button>
            )}
          </div>
        )}

        {agents.length === 0 ? <p className="token-hint">Add an AI member first.</p> : (
          <ul className="token-agents">
            {agents.map((agent) => {
              const share = getAgentShare(draft, agent.id, data.aiLimit);
              const limit = share ? tokenPortion(data.status.fiveHourLimit, share.fraction) : null;
              const together = mode === "custom" && !percents[agent.id] && unset > 1;
              return (
                <li key={agent.id}>
                  <div>
                    <strong>{agent.displayName} <small>{agent.role}</small></strong>
                    <span>
                      Used {number(agent.fiveHourUsed)} in 5 hours
                      {limit !== null && ` · ${together ? "shared limit" : "limit"} ${number(limit)}`}
                    </span>
                  </div>
                  {mode === "custom" && (
                    <label className="token-input">
                      <input inputMode="numeric" placeholder="–" aria-label={`Share for ${agent.displayName} in percent`} disabled={!data.canEdit} value={percents[agent.id] ?? ""} onChange={(event) => { setPercents((current) => ({ ...current, [agent.id]: digits(event.target.value, 3) })); changed(); }} />
                      <span>%</span>
                    </label>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {(problem || error) && <div className="settings-feedback error" role="alert">{problem || error}</div>}
        {saved && <div className="settings-feedback success" role="status"><Check size={16} /> Saved. The new limits work from the next AI message.</div>}
        {data.canEdit
          ? <div className="settings-form-actions"><button type="button" className="settings-save" disabled={saving || Boolean(problem)} onClick={() => void save()}>{saving ? "Saving…" : "Save"}</button></div>
          : <p className="token-hint">Only the workspace owner can change this.</p>}
      </div>

      <div className="settings-card">
        <h3>Buy extra tokens</h3>
        <p className="token-hint">
          Extra tokens are used when your plan limit, or an AI&rsquo;s own limit, runs out. They last until your current plan ends or you
          switch to another plan. Renewing the same plan before it ends keeps them.
        </p>
        {!data.planEndsAt ? (
          <div className="token-row spread">
            <span>You need an active paid plan to buy extra tokens.</span>
            <button type="button" className="settings-save" onClick={onChoosePlan}>See plans</button>
          </div>
        ) : !data.canEdit ? <p className="token-hint">Only the workspace owner can buy extra tokens.</p> : (
          <>
            <div className="token-row">
              {BUY_PRESETS.map((value) => (
                <button type="button" key={value} className={millions === value ? "chip selected" : "chip"} onClick={() => setBuyM(String(value))}>{value}M</button>
              ))}
              <label className="token-input wide">
                <input inputMode="numeric" aria-label="Extra tokens in millions" value={buyM} onChange={(event) => setBuyM(digits(event.target.value, 3))} />
                <span>M</span>
              </label>
            </div>
            <div className="token-row spread">
              <span>
                {validBuy
                  ? <><strong>PKR {number(millions * EXTRA_TOKENS_PRICE_PER_M_PKR)}</strong> for {number(millions * 1_000_000)} tokens</>
                  : <span className="token-warning">Choose from {EXTRA_TOKENS_MIN_M}M to {EXTRA_TOKENS_MAX_M}M.</span>}
                <small>PKR {EXTRA_TOKENS_PRICE_PER_M_PKR} per 1M · minimum {EXTRA_TOKENS_MIN_M}M · your plan ends on {new Date(data.planEndsAt).toLocaleDateString()}</small>
              </span>
              <button type="button" className="settings-save" disabled={!validBuy} onClick={() => onBuy(millions)}>Buy</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
