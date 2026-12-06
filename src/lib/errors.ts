const messages = {
  conflict:
    'Este elemento cambió en otra sesión. Carga la versión actual antes de volver a guardar.',
  project_conflict: 'El proyecto cambió en otra sesión. Carga sus datos actuales para editarlo.',
  reference_conflict:
    'La referencia cambió en otra sesión. Cierra el diálogo y revisa la versión actual.',
  import_collision:
    'El destino o algún identificador ya existe. Importa con identificadores nuevos; no se reemplazó ningún dato.',
  import_limit:
    'La estructura supera los límites compatibles. Divide el WBS y exporta o importa por ramas.',
  export_invalid:
    'No se generó el JSON: hay datos incompatibles. Revisa los campos y enlaces de la estructura antes de exportar.',
  invalid_parent: 'El elemento superior no existe en este proyecto.',
  invalid_cycle: 'No puedes mover una rama tomando como destino ella misma o un descendiente.',
  parent_archived: 'Restaura primero el elemento superior archivado.',
  invalid_depth: 'La estructura admite un máximo de cuatro niveles.',
  item_archived: 'Este elemento está archivado. Restáuralo antes de editarlo.',
  delete_active: 'Solo puedes eliminar permanentemente elementos archivados.',
  delete_dependency:
    'No se eliminó la rama porque otros registros aún dependen de ella. Si está vinculada a un hito del Roadmap, quita ese vínculo primero.',
  roadmap_phase: 'La fase seleccionada no está disponible en este proyecto.',
  phase_archived: 'Restaura primero la fase archivada.',
  backlog_assignee:
    'El responsable ya no pertenece a este proyecto. Selecciona un miembro vigente.',
  backlog_link:
    'Uno o más vínculos no existen en este proyecto. Revisa el WBS y el hito seleccionados.',
  roadmap_link:
    'Uno o más elementos WBS vinculados no existen en este proyecto. Revisa los vínculos.',
  delete_conflict: 'La rama cambió en otra sesión. Cierra la confirmación y vuelve a revisarla.',
  invalid_input: 'Revisa los datos introducidos y vuelve a intentarlo.',
  forbidden: 'No tienes permiso para realizar esta operación en el proyecto.',
  session_expired: 'La sesión ya no es válida. Vuelve a iniciar sesión.',
  connection: 'No se pudo conectar con Supabase. Comprueba la conexión y vuelve a intentarlo.',
  database_setup:
    'La API de Supabase no está disponible para esta operación. Revisa la Data API y las migraciones.',
  database: 'No pudimos completar la operación en Supabase. Vuelve a intentarlo.',
  storage:
    'No pudimos acceder a los datos de este navegador. Comprueba que el almacenamiento esté habilitado.',
} as const

export type ErrorCode = keyof typeof messages

export class WorkspaceError extends Error {
  constructor(readonly code: ErrorCode) {
    super(messages[code])
    this.name = 'WorkspaceError'
  }
}

export function errorMessage(error: unknown) {
  return error instanceof WorkspaceError ? error.message : messages.database
}

export function isConflict(error: unknown) {
  return (
    error instanceof WorkspaceError &&
    (error.code === 'conflict' ||
      error.code === 'project_conflict' ||
      error.code === 'reference_conflict' ||
      error.code === 'delete_conflict')
  )
}

export function fromDatabaseError(error: { code: string; message: string }, status: number) {
  if ([0, 502, 503, 504].includes(status)) return new WorkspaceError('connection')
  if (status === 404 || ['PGRST106', 'PGRST202', 'PGRST205'].includes(error.code)) {
    return new WorkspaceError('database_setup')
  }
  if (
    (error.code === 'PT409' || error.code === 'PT422') &&
    Object.hasOwn(messages, error.message)
  ) {
    return new WorkspaceError(error.message as ErrorCode)
  }
  if (['PGRST301', 'PGRST302', 'PGRST303'].includes(error.code)) {
    return new WorkspaceError('session_expired')
  }
  if (error.code === '42501') return new WorkspaceError('forbidden')
  if (['23514', '22P02', '23502', '22003', '22007', '22008', '22023'].includes(error.code)) {
    return new WorkspaceError('invalid_input')
  }
  return new WorkspaceError('database')
}
