import { memo, useEffect, useState } from "react";
import { DATASET } from "../lib/dataset";
import type { Tag } from "../lib/buildState";

const MIN_LEVEL = 1;
const MAX_LEVEL = 100;
const CAMPAIGN_PASSIVES = DATASET.weaponSetBudget;

interface Props {
  hasClass: boolean;
  mainUsed: number;
  budget: number;
  baseBudget: number;
  sharedUsed: number;
  sharedBudget: number;
  bonus: number;
  ascUsed: number;
  ascBudget: number;
  mode: Tag;
  set1: number;
  set2: number;
  swapMax: number;
  setMode: (m: Tag) => void;
  setBaseBudget: (n: number) => void;
  onClear: () => void;
}

function BuildPanel({
  hasClass: _hasClass,
  mainUsed,
  budget,
  baseBudget,
  sharedUsed,
  sharedBudget,
  bonus,
  ascUsed,
  ascBudget,
  mode,
  set1,
  set2,
  swapMax,
  setMode,
  setBaseBudget,
  onClear,
}: Props) {
  const derivedLevel = Math.max(MIN_LEVEL, Math.min(MAX_LEVEL, baseBudget - (CAMPAIGN_PASSIVES - 1)));
  const [levelInput, setLevelInput] = useState(String(derivedLevel));
  const [budgetInput, setBudgetInput] = useState(String(Math.max(1, baseBudget)));

  useEffect(() => {
    setLevelInput(String(derivedLevel));
  }, [derivedLevel]);

  useEffect(() => {
    setBudgetInput(String(Math.max(1, baseBudget)));
  }, [baseBudget]);

  const commitLevel = (raw: string) => {
    const parsed = parseInt(raw, 10);
    const clamped = Number.isFinite(parsed) ? Math.max(MIN_LEVEL, Math.min(MAX_LEVEL, parsed)) : derivedLevel;
    setLevelInput(String(clamped));
    const nextBudget = (clamped - 1) + CAMPAIGN_PASSIVES;
    if (nextBudget !== baseBudget) setBaseBudget(nextBudget);
  };

  const commitBudget = (raw: string) => {
    const parsed = parseInt(raw, 10);
    const clamped = Number.isFinite(parsed) ? Math.max(1, Math.min(1000, parsed)) : Math.max(1, baseBudget);
    setBudgetInput(String(clamped));
    if (clamped !== baseBudget) setBaseBudget(clamped);
  };

  return (
    <div className="panel build">
      <div className="build__stat">
        <span className="build__label">Level</span>
        <input
          className="build__budget build__level"
          type="number"
          value={levelInput}
          min={MIN_LEVEL}
          max={MAX_LEVEL}
          onChange={(e) => {
            const val = e.target.value;
            setLevelInput(val);
            const parsed = parseInt(val, 10);
            if (Number.isFinite(parsed) && parsed >= MIN_LEVEL && parsed <= MAX_LEVEL) {
              setBaseBudget((parsed - 1) + CAMPAIGN_PASSIVES);
            }
          }}
          onBlur={() => commitLevel(levelInput)}
          title={`Character level (${MIN_LEVEL}–${MAX_LEVEL}). Grants 1 passive point per level above 1 (+${CAMPAIGN_PASSIVES} campaign passives).`}
        />
      </div>

      <div className="build__sep" />

      <div className="build__stat">
        <span className="build__label">Passives</span>
        <span className={"build__val" + (mainUsed > budget ? " over" : "")}>
          {mainUsed}
          <span className="build__slash">/</span>
          <input
            className="build__budget"
            type="number"
            value={budgetInput}
            min={1}
            max={1000}
            onChange={(e) => {
              const val = e.target.value;
              setBudgetInput(val);
              const parsed = parseInt(val, 10);
              if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 1000) {
                setBaseBudget(parsed);
              }
            }}
            onBlur={() => commitBudget(budgetInput)}
            title={`Base passive points (${CAMPAIGN_PASSIVES} campaign + level - 1). Editable.`}
          />
          {bonus > 0 && <span className="build__bonus">+{bonus}</span>}
        </span>
        {sharedBudget !== budget && <span className="build__sets" title="Shared points plus the larger weapon set count toward the total budget.">
          Shared {sharedUsed}/{sharedBudget}
        </span>}
      </div>

      <div className="build__sep" />

      <div className="build__stat">
        <span className="build__label">Ascendancy</span>
        <span className={"build__val" + (ascUsed > ascBudget ? " over" : "")}>
          {ascUsed}
          <span className="build__slash">/</span>
          {ascBudget}
        </span>
      </div>

      <div className="build__sep" />

      <div className="build__stat">
        <span className="build__label">Weapon Swap</span>
        <div className="build__seg">
          <button className={mode === 0 ? "active" : ""} onClick={() => setMode(0)} title="Shared — allocate / remove">
            Shared
          </button>
          <button
            className={"set1" + (mode === 1 ? " active" : "")}
            onClick={() => setMode(1)}
            title="Allocate Set I (red)"
          >
            Set I
          </button>
          <button
            className={"set2" + (mode === 2 ? " active" : "")}
            onClick={() => setMode(2)}
            title="Allocate Set II (green)"
          >
            Set II
          </button>
        </div>
        <span className="build__sets">
          <span className="s1" title="Set I points">
            {set1}
            <span className="cap">/{swapMax}</span>
          </span>
          <span className="s2" title="Set II points">
            {set2}
            <span className="cap">/{swapMax}</span>
          </span>
        </span>
      </div>

      <div className="build__sep" />

      <button className="build__clear" onClick={onClear} title="Reset allocation" aria-label="Reset">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
          <path d="M3 3v5h5" />
        </svg>
      </button>
    </div>
  );
}

export default memo(BuildPanel);
