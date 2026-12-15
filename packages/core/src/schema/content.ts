import { z } from "zod";
import { baseQuantity } from "../domain/amount.ts";

export const idSchema = z.string().uuid();

const positiveInt = z.number().int().positive();
const minutes = z.number().int().nonnegative();
/** The top of a range, as in "2–3 cloves" or "Serves 4–6". Always more than the quantity itself. */
const upTo = z.object({ num: positiveInt, den: positiveInt }).optional();
const rangeIsOrdered = (q: { num: number; den: number; max?: { num: number; den: number } | undefined }) =>
  !q.max || q.max.num * q.den > q.num * q.max.den;

export const amountSchema = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("measured"),
      num: positiveInt,
      den: positiveInt,
      unit: z.string().trim().min(1).nullable(),
      max: upTo,
      /** For the lower quantity. A range is compared and searched by where it starts. */
      base: z.object({
        dimension: z.enum(["mass", "volume", "count"]),
        value: z.number().nonnegative(),
      }),
    })
    .refine(
      (a) => {
        const base = baseQuantity(a, a.unit);
        return base.dimension === a.base.dimension && base.value === a.base.value;
      },
      { message: "base does not match the quantity and unit; build amounts with measured()" },
    )
    .refine(rangeIsOrdered, { message: "the top of a range must be more than its start" }),
  z.object({ kind: z.literal("to_taste") }),
  z.object({ kind: z.literal("none") }),
]);

export const sectionSchema = z.object({ id: idSchema, title: z.string().trim().min(1) });

export const ingredientSchema = z.object({
  id: idSchema,
  sectionId: idSchema.nullable(),
  amount: amountSchema,
  item: z.string().trim().min(1),
  note: z.string().trim().min(1).nullable(),
});

export const stepSchema = z.object({ id: idSchema, text: z.string().trim().min(1) });

export const photoSchema = z.object({
  id: idSchema,
  /** A reference to a stored file (URL or storage key), never image data. */
  image: z
    .string()
    .min(1)
    .refine((s) => !s.startsWith("data:"), { message: "store a reference, not image data" }),
  label: z.string().nullable(),
  alt: z.string(),
});

/** Tools rather than inputs, so equipment has no amount and doesn't scale. */
export const equipmentSchema = z.object({
  id: idSchema,
  item: z.string().trim().min(1),
  note: z.string().trim().min(1).nullable(),
});

export const contentSchema = z
  .object({
    title: z.string().trim().min(1),
    /** The blurb. Optional section: null when it isn't on the page (see domain/sections.ts). */
    description: z.string().nullable(),
    category: z.string().trim().min(1).nullable(),
    yield: z
      .object({ num: positiveInt, den: positiveInt, max: upTo, label: z.string().trim().min(1) })
      .refine(rangeIsOrdered, { message: "the top of a range must be more than its start" })
      .nullable(),
    time: z
      .object({
        totalMinutes: minutes,
        prepMinutes: minutes.nullable(),
        cookMinutes: minutes.nullable(),
      })
      .nullable(),
    /** True when ingredients must be used in the listed order. */
    ingredientsOrdered: z.boolean(),
    sections: z.array(sectionSchema),
    ingredients: z.array(ingredientSchema),
    steps: z.array(stepSchema),
    /** Optional sections, like description. */
    photos: z.array(photoSchema).nullable(),
    equipment: z.array(equipmentSchema).nullable(),
  })
  .superRefine((content, ctx) => {
    const seen = new Set<string>();
    for (const list of ["sections", "ingredients", "steps", "photos", "equipment"] as const) {
      content[list]?.forEach((block, i) => {
        if (seen.has(block.id)) {
          ctx.addIssue({ code: "custom", path: [list, i, "id"], message: "duplicate block id" });
        }
        seen.add(block.id);
      });
    }
    const sections = new Set(content.sections.map((s) => s.id));
    content.ingredients.forEach((row, i) => {
      if (row.sectionId !== null && !sections.has(row.sectionId)) {
        ctx.addIssue({ code: "custom", path: ["ingredients", i, "sectionId"], message: "unknown section" });
      }
    });
  });

export type Amount = z.infer<typeof amountSchema>;
export type Section = z.infer<typeof sectionSchema>;
export type Ingredient = z.infer<typeof ingredientSchema>;
export type Step = z.infer<typeof stepSchema>;
export type Photo = z.infer<typeof photoSchema>;
export type Equipment = z.infer<typeof equipmentSchema>;
export type RecipeContent = z.infer<typeof contentSchema>;
