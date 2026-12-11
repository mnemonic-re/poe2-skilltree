import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import Tooltip from "./Tooltip";
import type { TreeNode, NodeOverride, ParsedTree } from "../types";

export interface HoverHandle {
  setHover: (node: TreeNode | null, x: number, y: number) => void;
}

interface Props {
  tree: ParsedTree | null;
  allocated: Set<string>;
  onChoose: (node: TreeNode) => void;
  overrides: Map<string, NodeOverride> | null;
  className?: string;
}

/**
 * Owns hover state so the rest of the app never re-renders on mousemove.
 * Re-renders only when the *hovered node* changes (enter / leave / switch),
 * not on every pixel of movement.
 */
const HoverLayer = forwardRef<HoverHandle, Props>(function HoverLayer(
  { overrides, className, tree, allocated, onChoose },
  ref
) {
  const [h, setH] = useState<{ node: TreeNode; x: number; y: number } | null>(null);
  const dismiss = useRef<ReturnType<typeof setTimeout> | null>(null);
  const keepOpen = () => { if (dismiss.current) clearTimeout(dismiss.current); dismiss.current = null; };
  useEffect(() => keepOpen, []);

  useImperativeHandle(
    ref,
    () => ({
      setHover: (node, x, y) => {
        keepOpen();
        // Allow crossing the small gap into a long, scrollable reveal tooltip.
        if (!node) { dismiss.current = setTimeout(() => setH(null), 180); return; }
        setH((prev) => {
          const prevKey = prev?.node.key ?? null;
          const nextKey = node?.key ?? null;
          if (prevKey === nextKey) return prev; // same target → bail, no re-render
          return node ? { node, x, y } : null;
        });
      },
    }),
    []
  );

  if (!h) return null;
  return (
    <Tooltip
      node={h.node}
      x={h.x}
      y={h.y}
      override={overrides?.get(h.node.key)}
      className={className}
      choices={tree?.nodeList.filter((node) => node.isMultipleChoiceOption && node.multipleChoiceParent === h.node.key)}
      allocated={allocated}
      onChoose={onChoose}
      onPointerEnter={keepOpen}
      onPointerLeave={() => { keepOpen(); setH(null); }}
    />
  );
});

export default HoverLayer;
