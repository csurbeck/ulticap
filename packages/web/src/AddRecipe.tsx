import type { Folder } from "@ulticap/core";
import { useState } from "react";
import { ImportDialog } from "./ImportDialog.tsx";
import type { LibraryRecipe } from "./library.ts";
import { NewRecipeDialog } from "./NewRecipeDialog.tsx";
import { PasteDialog } from "./PasteDialog.tsx";
import { StartDialog } from "./StartDialog.tsx";

interface AddRecipeProps {
  recipes: LibraryRecipe[];
  /** Where the new recipe goes, if they're looking at a folder. */
  folder: Folder | undefined;
  onClose: () => void;
  onCreated: (recipeId: string) => void;
}

/** The windows for a new recipe: first where it's coming from, then that way of adding it. */
export function AddRecipe(props: AddRecipeProps) {
  const [step, setStep] = useState<"start" | "write" | "import" | { address: string }>("start");
  const back = () => setStep("start");

  if (step === "start") {
    return (
      <StartDialog
        onClose={props.onClose}
        onImport={() => setStep("import")}
        onPaste={() => setStep({ address: "" })}
        onWrite={() => setStep("write")}
      />
    );
  }
  if (step === "write") return <NewRecipeDialog {...props} onBack={back} />;
  if (step === "import") return <ImportDialog {...props} onBack={back} onPaste={(address) => setStep({ address })} />;
  return <PasteDialog {...props} address={step.address} onBack={step.address ? () => setStep("import") : back} />;
}
