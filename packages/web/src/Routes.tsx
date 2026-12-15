import { useRoute } from "./app.ts";
import { RecipeList } from "./RecipeList.tsx";

export function Routes() {
  const route = useRoute();
  // One component for the list and the recipe, so the list stays put while recipes change.
  return <RecipeList recipeId={route?.recipeId ?? null} />;
}
