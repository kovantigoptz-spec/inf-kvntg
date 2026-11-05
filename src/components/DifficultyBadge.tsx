import { Badge } from "@/components/ui/badge";
import { DIFFICULTY_LABELS } from "../../contracts/types";

const STYLES: Record<string, string> = {
  easy: "bg-emerald-100 text-emerald-900 hover:bg-emerald-100 border-emerald-300 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/40 dark:hover:bg-emerald-500/15",
  medium: "bg-amber-100 text-amber-900 hover:bg-amber-100 border-amber-300 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/40 dark:hover:bg-amber-500/15",
  hard: "bg-red-100 text-red-900 hover:bg-red-100 border-red-300 dark:bg-red-500/15 dark:text-red-300 dark:border-red-500/40 dark:hover:bg-red-500/15",
};

export function DifficultyBadge({ difficulty }: { difficulty: keyof typeof DIFFICULTY_LABELS }) {
  return (
    <Badge variant="outline" className={STYLES[difficulty]}>
      {DIFFICULTY_LABELS[difficulty]}
    </Badge>
  );
}
