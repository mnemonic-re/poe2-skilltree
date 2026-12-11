import { memo } from "react";
import { motion, AnimatePresence } from "framer-motion";
import type { ClassInfo } from "../types";
import { DATASET } from "../lib/dataset";
import { ASCENDANCY_BACKGROUNDS } from "../lib/backgrounds";

interface Props {
  classes: ClassInfo[];
  selectedClass: number | null;
  selectedAsc: string | null;
  onSelectClass: (idx: number | null) => void;
  onSelectAsc: (id: string | null) => void;
  onViewArtwork: (className: string) => void;
}

const isPlayable = (c: ClassInfo) => c.ascendancies.some((a) => a && a.name) || DATASET.previewClasses.includes(c.name);

function ClassPanel({
  classes,
  selectedClass,
  selectedAsc,
  onSelectClass,
  onSelectAsc,
  onViewArtwork,
}: Props) {
  const cls = selectedClass != null ? classes[selectedClass] : null;
  const ascendancies = cls ? cls.ascendancies.filter((a) => a && a.name) : [];
  const hasArtwork = !!cls && ASCENDANCY_BACKGROUNDS.some((p) => p.className === cls.name);

  return (
    <motion.div
      className="panel classes"
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, delay: 0.2 }}
    >
      <div className="panel__title">Class · Ascendancy</div>
      <div className="class-grid">
        {classes.map((c, i) => (
          isPlayable(c) &&
          <button
            key={c.name}
            className={
              "class-chip" +
              (selectedClass === i ? " active" : "") +
              (isPlayable(c) ? "" : " legacy")
            }
            onClick={() => onSelectClass(selectedClass === i ? null : i)}
          >
            {c.name}
          </button>
        ))}
      </div>

      {cls && cls.ascendancies.length === 0 && <div className="class-preview-note">
        {hasArtwork ? <>Ascendancy skill nodes are pending. <button className="class-chip" onClick={() => onViewArtwork(cls.name)}>View artwork</button></>
          : "Ascendancy artwork and nodes will be added when available."}
      </div>}
      {cls && cls.ascendancies.some((a) => a.preview) && <div className="class-preview-note">
        Revealed nodes are available to inspect. Full tree pending.
      </div>}

      <AnimatePresence>
        {ascendancies.length > 0 && (
          <motion.div
            className="asc-row"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
          >
            {!selectedAsc && <div className="class-preview-note">Choose an ascendancy to display it in the centre.</div>}
            {ascendancies.map((a) => {
              return (
                <button
                  type="button"
                  key={a.id}
                  aria-pressed={selectedAsc === a.id}
                  className={
                    "asc-chip" +
                    (selectedAsc === a.id ? " active" : "")
                  }
                  onClick={() => onSelectAsc(selectedAsc === a.id ? null : a.id)}
                >
                  <span className="asc-chip__name">{a.name}</span>
                  <span className="asc-chip__tag">{a.preview ? "REVEAL PREVIEW" : a.backgroundFrame ? "ASCENDANCY" : a.id}</span>
                </button>
              );
            })}
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

export default memo(ClassPanel);
