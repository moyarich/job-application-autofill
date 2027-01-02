import type { ResumeLibraryData } from "../../types/feature-props";
import { Pencil } from "lucide-react";
export function LocalProfiles({
  controller,
}: {
  controller: Pick<ResumeLibraryData, "profiles" | "renamePerson">;
}) {
  return (
    <div className="actions">
      <strong>{controller.profiles[0]?.name}</strong>
      <button
        className="secondary"
        type="button"
        onClick={() => void controller.renamePerson()}
      >
        <Pencil size={14} /> Rename
      </button>
    </div>
  );
}
