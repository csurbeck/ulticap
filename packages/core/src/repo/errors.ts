/** Also used when the user may not see the thing, so its existence isn't revealed. */
export class NotFoundError extends Error {
  override name = "NotFoundError";
}

export class NotAllowedError extends Error {
  override name = "NotAllowedError";
}

/** The recipe was saved elsewhere since the editor loaded it. Nothing was written. */
export class VersionConflictError extends Error {
  override name = "VersionConflictError";
  readonly currentVersionId: string;

  constructor(currentVersionId: string) {
    super("The recipe has changed since it was loaded");
    this.currentVersionId = currentVersionId;
  }
}
