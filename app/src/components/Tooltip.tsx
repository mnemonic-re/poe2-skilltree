import { useLayoutEffect, useRef, useState } from "react";
import type { TreeNode, NodeOverride } from "../types";
import { cleanStat, KIND_LABEL } from "../lib/text";

interface Props {
  node: TreeNode;
  x: number;
  y: number;
  override?: NodeOverride;
  className?: string;
  choices?: TreeNode[];
  allocated?: Set<string>;
  onChoose?: (node: TreeNode) => void;
  onPointerEnter?: () => void;
  onPointerLeave?: () => void;
}

export default function Tooltip({ node, x, y, override, className, choices = [], allocated, onChoose, onPointerEnter, onPointerLeave }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const detailed = !!(node.skills?.length || node.definitions?.length || choices.length);
  const chosen = choices.find((choice) => allocated?.has(choice.key));
  const skills = [...(node.skills ?? []), ...(choices.length ? [] : chosen?.skills ?? [])];
  const width = Math.min(choices.length > 1 ? 620 : detailed ? 440 : 340, window.innerWidth - 32);
  const left = Math.max(16, Math.min(x + 12, window.innerWidth - width - 16));
  const [top, setTop] = useState(() => Math.max(16, Math.min(y + 12, window.innerHeight - 300)));

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const height = el.offsetHeight;
    setTop(Math.max(16, Math.min(y + 12, window.innerHeight - height - 16)));
  }, [node.key, x, y, choices.length, chosen?.key]);

  const kindClass =
    node.kind === "keystone" ? "k-keystone" : node.kind.includes("otable") ? "k-notable" : "";

  // When a class is selected, some shared start nodes show a class-specific variant.
  const name = override?.name || node.name || "Unnamed";
  const stats = override?.stats ?? node.stats;

  return (
    <div
      ref={ref}
      className={`tooltip ${kindClass}${detailed ? " tooltip--detailed" : ""}`}
      style={{ left, top, width, maxHeight: window.innerHeight - 32 }}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
    >
      <div className="tooltip__name">{name}</div>
      <div className="tooltip__kind">
        {KIND_LABEL[node.kind]}
        {override ? ` · ${className} variant` : node.ascendancyId ? ` · ${node.ascendancyName ?? node.ascendancyId}` : ""}
        {node.preview && " · Reveal preview"}
      </div>
      {stats.map((s, i) =>
        cleanStat(s)
          .split("\n")
          .map((line, j) => (
            <div className="tooltip__stat" key={`${i}-${j}`}>
              {line}
            </div>
          ))
      )}
      {node.stats.length === 0 && node.kind === "mastery" && (
        <div className="tooltip__stat" style={{ color: "var(--ink-faint)" }}>
          Mastery — grants a choice of bonuses.
        </div>
      )}
      {node.flavourText.length > 0 && (
        <div className="tooltip__flavour">{node.flavourText.join(" ")}</div>
      )}

      {choices.length > 0 && <section className="tooltip__skill">
        <h3>Select one option</h3>
        {choices.map((choice, index) => {
          const isSelected = !!allocated?.has(choice.key);
          return (
            <button
              type="button"
              className={`tooltip__choice${isSelected ? " active" : ""}`}
              key={choice.key}
              onClick={() => onChoose?.(choice)}
              aria-pressed={isSelected}
            >
              <div className="tooltip__choice-title">
                {index + 1}. {choice.name}{isSelected ? " — selected" : ""}
              </div>
              {choice.stats.map((line, idx) => (
                <div className="tooltip__stat" key={`${choice.key}-stat-${idx}`}>
                  {cleanStat(line)}
                </div>
              ))}
              {choice.skills?.map((sk) => (
                <div className="tooltip__choice-skill" key={`${choice.key}-${sk.name}`}>
                  {sk.description && <div className="tooltip__description">{cleanStat(sk.description)}</div>}
                  {sk.stats.map((line, idx) => (
                    <div className="tooltip__stat" key={`${choice.key}-${sk.name}-${idx}`}>
                      {cleanStat(line)}
                    </div>
                  ))}
                </div>
              ))}
              {choice.descriptionPending && <div className="tooltip__description">Skill description pending.</div>}
            </button>
          );
        })}
        {chosen && chosen.flavourText.length > 0 && (
          <div className="tooltip__flavour">{chosen.flavourText.join(" ")}</div>
        )}
      </section>}

      {skills.map((skill) => <section className="tooltip__skill" key={skill.name}>
        <h3>{skill.name}</h3>
        <div className="tooltip__kind">{skill.category} · {skill.tags.join(", ")}</div>
        <div className="tooltip__snapshot">Values transcribed from the supplied image</div>
        {skill.properties.map((line) => <div className="tooltip__property" key={line}>{cleanStat(line)}</div>)}
        {skill.requirements.map((line) => <div className="tooltip__property" key={line}>{cleanStat(line)}</div>)}
        <p className="tooltip__description">{cleanStat(skill.description)}</p>
        {skill.stats.map((line) => <div className="tooltip__stat" key={line}>{cleanStat(line)}</div>)}
        {skill.quality.length > 0 && <h4>Additional effects from quality</h4>}
        {skill.quality.map((line) => <div className="tooltip__stat" key={line}>{cleanStat(line)}</div>)}
      </section>)}
      {node.definitions?.map((definition) => <section className="tooltip__skill" key={definition.name}>
        <h3>{definition.name}</h3>
        {definition.text.map((line) => <p className="tooltip__description" key={line}>{cleanStat(line)}</p>)}
      </section>)}

      {(node.isFree || node.isMultipleChoiceOption) && <div className="tooltip__stat">No additional point cost</div>}
      {node.isMultipleChoice && <div className="tooltip__stat">Choose one connected option.</div>}
      {node.unlockConstraint && <div className="tooltip__stat">Requires its linked prerequisite passives.</div>}
    </div>
  );
}
