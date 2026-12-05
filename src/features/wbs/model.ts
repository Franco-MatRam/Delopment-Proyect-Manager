import { z } from 'zod'

export const levelLabels = ['Nivel 1', 'Nivel 2', 'Nivel 3', 'Nivel 4'] as const
export const MAX_DEPTH = levelLabels.length
export const MAX_NAME_LENGTH = 120
export const MAX_NOTES_LENGTH = 8000

export const itemNameSchema = z
  .string()
  .trim()
  .min(1, 'Escribe un nombre.')
  .max(MAX_NAME_LENGTH, 'Máximo 120 caracteres.')

export const itemFieldsSchema = z.object({
  name: itemNameSchema,
  description: z.string().max(MAX_NOTES_LENGTH, 'Máximo 8000 caracteres.'),
  deliverable: z.string().max(MAX_NOTES_LENGTH, 'Máximo 8000 caracteres.'),
  acceptance_notes: z.string().max(MAX_NOTES_LENGTH, 'Máximo 8000 caracteres.'),
})

export const itemSchema = z.object({
  id: z.uuid(),
  project_id: z.uuid(),
  parent_id: z.uuid().nullable(),
  name: z.string(),
  description: z.string(),
  deliverable: z.string(),
  acceptance_notes: z.string(),
  position: z.int().nonnegative(),
  color: z.string().nullable(),
  created_by: z.uuid(),
  created_at: z.string(),
  updated_at: z.string(),
  archived_at: z.string().nullable(),
  version: z.int().positive(),
})

export type ItemFields = z.infer<typeof itemFieldsSchema>
export type WbsItem = z.infer<typeof itemSchema>

export function getItemFields(item: WbsItem): ItemFields {
  return {
    name: item.name,
    description: item.description,
    deliverable: item.deliverable,
    acceptance_notes: item.acceptance_notes,
  }
}
