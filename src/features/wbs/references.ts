import { z } from 'zod'

export const standardReferenceTypes = [
  'document',
  'technical',
  'asset',
  'code',
  'video',
  'other',
  'link',
] as const
// Legacy references can be opened, edited and imported, but this is not a default for new ones.
export const legacyReferenceType = 'gameplay'
const predefinedReferenceTypeSchema = z.enum([...standardReferenceTypes, legacyReferenceType])
const customPrefix = 'custom:'
const customReferenceTypeSchema = z.templateLiteral([customPrefix, z.string()]).refine((type) => {
  const label = type.slice(customPrefix.length)
  return (
    label.length > 0 &&
    [...label].length <= 80 &&
    label === label.trim() &&
    !/[\p{Cc}\p{Cs}]/u.test(label)
  )
}, 'Escribe una categoría de 1 a 80 caracteres sin caracteres de control.')

export const referenceTypeSchema = z.union([
  predefinedReferenceTypeSchema,
  customReferenceTypeSchema,
])
export type ReferenceType = z.infer<typeof referenceTypeSchema>

const referenceTypeLabels: Record<z.infer<typeof predefinedReferenceTypeSchema>, string> = {
  document: 'Documento',
  technical: 'Documentación técnica',
  asset: 'Recurso',
  [legacyReferenceType]: 'Referencia de diseño (heredada)',
  code: 'Código',
  video: 'Video',
  other: 'Otro',
  link: 'Enlace',
}

export function customReferenceType(label: string): z.infer<typeof customReferenceTypeSchema> {
  return `${customPrefix}${label}`
}

export function isCustomReferenceType(
  type: ReferenceType,
): type is z.infer<typeof customReferenceTypeSchema> {
  return type.startsWith(customPrefix)
}

export function getReferenceTypeLabel(type: ReferenceType) {
  return isCustomReferenceType(type) ? type.slice(customPrefix.length) : referenceTypeLabels[type]
}

const webUrlPattern =
  /^https?:\/\/([a-z0-9](?:[a-z0-9.-]*[a-z0-9])?|\[[0-9a-f:]+\])(?::[0-9]{1,5})?(?:[/?#].*)?$/i
const unsafeUrlCharacters = /[\s\p{Cc}\p{Cs}\\]/u

export function isWebUrl(value: string) {
  if (value.length > 2048 || unsafeUrlCharacters.test(value)) return false
  const host = webUrlPattern.exec(value)?.[1]
  if (!host || !URL.canParse(value)) return false
  return !/(^|\.)([0-9]+|0x[0-9a-f]*)$/i.test(host) || new URL(value).hostname === host
}

export const referenceFieldsSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, 'Escribe un título.')
    .max(160, 'El título admite hasta 160 caracteres.')
    .refine((value) => !/[\0\p{Cs}]/u.test(value), 'El título contiene caracteres no válidos.'),
  type: referenceTypeSchema,
  url: z
    .string()
    .refine(isWebUrl, 'Usa una URL HTTP o HTTPS válida, sin espacios ni credenciales.'),
})

// Read legacy values without normalizing them. The UI validates URLs again before making links.
export const referenceSchema = z.object({
  id: z.uuid(),
  wbs_item_id: z.uuid(),
  title: z.string(),
  type: referenceTypeSchema,
  url: z.string(),
  created_by: z.uuid(),
  created_at: z.iso.datetime({ offset: true }),
  updated_at: z.iso.datetime({ offset: true }),
})

const referenceTarget = { projectId: z.uuid(), itemId: z.uuid(), id: z.uuid() }
export const referenceCommandSchema = z.discriminatedUnion('kind', [
  z.object({ ...referenceTarget, kind: z.literal('create'), fields: referenceFieldsSchema }),
  z.object({
    ...referenceTarget,
    kind: z.literal('update'),
    expectedUpdatedAt: z.iso.datetime({ offset: true }),
    fields: referenceFieldsSchema,
  }),
  z.object({
    ...referenceTarget,
    kind: z.literal('delete'),
    expectedUpdatedAt: z.iso.datetime({ offset: true }),
  }),
])

export type WbsReference = z.infer<typeof referenceSchema>
export type ReferenceFields = z.infer<typeof referenceFieldsSchema>
export type ReferenceCommand = z.infer<typeof referenceCommandSchema>
