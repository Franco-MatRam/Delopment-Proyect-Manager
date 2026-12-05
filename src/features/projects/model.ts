import { z } from 'zod'

export const projectRoleSchema = z.enum(['owner', 'editor', 'viewer'])

export const projectFieldsSchema = z.object({
  name: z.string().trim().min(1, 'Escribe un nombre.').max(100, 'Máximo 100 caracteres.'),
  description: z.string().max(4000, 'Máximo 4000 caracteres.'),
})

export const projectRecordSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  description: z.string(),
  created_by: z.uuid(),
  created_at: z.string(),
  updated_at: z.string(),
  archived_at: z.string().nullable(),
})

export const projectSchema = projectRecordSchema.extend({ role: projectRoleSchema })

export type ProjectFields = z.infer<typeof projectFieldsSchema>
export type ProjectRecord = z.infer<typeof projectRecordSchema>
export type Project = z.infer<typeof projectSchema>
export type ProjectRole = z.infer<typeof projectRoleSchema>

export const projectRoleLabels: Record<ProjectRole, string> = {
  owner: 'Propietario',
  editor: 'Editor',
  viewer: 'Solo lectura',
}
