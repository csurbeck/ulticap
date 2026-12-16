import { useEffect, useRef, useState } from "react";
import { AddRecipe } from "./AddRecipe.tsx";
import { recipeHref, useRoute, useSideBySide } from "./app.ts";
import { useLibrary } from "./library.ts";
import { Nav } from "./Nav.tsx";
import { useProfile } from "./profile.ts";
import { ProfilePage } from "./ProfilePage.tsx";
import { RecipeList, viewedFolder } from "./RecipeList.tsx";

/** The navigation and whichever page is open. What both pages show is read once, here. */
export function Routes() {
  const { recipeId, page } = useRoute();
  const wide = useSideBySide();
  const shared = useLibrary();
  const profile = useProfile();
  const [adding, setAdding] = useState(false);
  const { library, reload } = shared;
  const onRecipes = page === "recipes";

  // Going to the profile and back returns to the recipe that was open beside the list.
  const lastOpen = useRef<string | null>(null);
  useEffect(() => {
    if (onRecipes) lastOpen.current = recipeId;
  }, [onRecipes, recipeId]);
  const returnTo = onRecipes ? recipeId : lastOpen.current;

  return (
    <>
      <div className={!wide && recipeId ? "top" : "top stays"}>
        <Nav
          at={adding ? "add" : onRecipes ? "recipes" : "profile"}
          recipesHref={wide && returnTo ? recipeHref(returnTo) : "#/"}
          profile={profile.profile}
          onAdd={() => setAdding(true)}
        />
      </div>
      {onRecipes ? (
        // One component for the list and the recipe, so the list stays put while recipes change.
        <RecipeList {...shared} recipeId={recipeId} onNew={() => setAdding(true)} />
      ) : (
        <ProfilePage {...shared} {...profile} reloadLibrary={reload} tab={page} />
      )}
      {adding && (
        <AddRecipe
          recipes={library?.recipes ?? []}
          folder={onRecipes ? library?.folders.find((f) => f.id === viewedFolder()) : undefined}
          onClose={() => setAdding(false)}
          onCreated={async (id) => {
            await reload();
            setAdding(false);
            location.hash = recipeHref(id);
          }}
        />
      )}
    </>
  );
}
