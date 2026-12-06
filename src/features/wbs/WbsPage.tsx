import { lazy, Suspense, useCallback, useMemo, useState } from 'react'
import { ListTree, Plus, Upload } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { SectionHeading } from '../../app/layouts/SectionHeading'
import { useWorkspace } from '../../app/workspace-context'
import type { WorkspaceAccess } from '../../app/workspace-context'
import { InlineError, LoadingState } from '../../components/ui/Notice'
import { LeaveWarning, useLeaveGuard } from '../../hooks/useLeaveGuard'
import { errorMessage, isConflict, WorkspaceError } from '../../lib/errors'
import type { WorkspaceRepository } from '../../lib/repository'
import { RelatedTasks } from '../backlog/RelatedTasks'
import type { Project } from '../projects/model'
import { demoFocusId } from '../../lib/demo/seed'
import { archiveProblem, branchRows, itemRevision, prepareCopies, selectionRoots } from './batch'
import type { DeleteBranch, MoveDestination, WbsBatch } from './batch'
import { ArchiveDialog } from './components/ArchiveDialog'
import { CreateItemDialog } from './components/CreateItemDialog'
import type { CreateTarget } from './components/CreateItemDialog'
import { DeleteBranchDialog } from './components/DeleteBranchDialog'
import { ExportDialog } from './components/ExportDialog'
import { HistoryDialog } from './components/HistoryDialog'
import { ImportDialog } from './components/ImportDialog'
import { MoveDialog } from './components/MoveDialog'
import { PropertiesPanel, SaveStatus } from './components/PropertiesPanel'
import type { PropertiesFocusRequest } from './components/PropertiesPanel'
import { ReferencesSection } from './components/ReferencesSection'
import { WbsMenu } from './components/WbsMenu'
import { WbsBranchControls, WbsPane, WbsTreePane } from './components/WbsPane'
import { WbsTable } from './components/WbsTable'
import { WbsTableColumns, WbsTableTools } from './components/WbsTableTools'
import { WbsToolbar } from './components/WbsToolbar'
import { getItemFields, MAX_DEPTH } from './model'
import type { ItemFields, WbsItem } from './model'
import { useStructureImport } from './queries'
import { changeSelection } from './selection'
import type { ContextRequest, WbsSelection, WbsViewActions } from './selection'
import { emptyTableFilters, indexTable, nextTableSort, projectTableRows } from './table-view'
import type { TableSort } from './table-view'
import { buildTree, getTreeView, searchTree, visibleRows } from './tree'
import type { TreeRow } from './tree'
import { useWbsData } from './useWbsData'
import { useWbsViewPreferences } from './view-preferences'
import type { TableColumn, WbsView } from './view-preferences'

const WbsDiagram = lazy(() => import('./components/WbsDiagram'))
const noItems: WbsItem[] = []
type Draft = { initial: ItemFields; fields: ItemFields; version: number }
type BatchDialog = { kind: 'move' | 'archive' | 'restore'; roots: TreeRow[] }
type DataDialog =
  | { kind: 'history'; item?: WbsItem }
  | { kind: 'export'; scope: 'project' | 'selection' }
  | { kind: 'import' }
  | { kind: 'delete'; name: string; input: DeleteBranch }

const successMessages = {
  move: 'Movimiento guardado.',
  duplicate: 'Copias creadas.',
  archive: 'Selección archivada.',
  restore: 'Selección restaurada.',
}

export function WbsPage() {
  const { project, access, selectProject } = useWorkspace()
  const [params] = useSearchParams()
  const focus = params.get('focus')
  const [emptyImportOpen, setEmptyImportOpen] = useState(false)

  if (project && !emptyImportOpen) {
    return (
      <WbsWorkspace
        key={`${access.mode}:${project.id}:${focus ?? ''}`}
        focus={focus}
        project={project}
        repository={access.repository}
        mode={access.mode}
        selectProject={selectProject}
      />
    )
  }

  return <WbsWithoutProject importOpen={emptyImportOpen} setImportOpen={setEmptyImportOpen} />
}

function WbsWithoutProject({
  importOpen,
  setImportOpen,
}: {
  importOpen: boolean
  setImportOpen: (open: boolean) => void
}) {
  const { access, projects, selectProject, unavailableProject } = useWorkspace()
  const importer = useStructureImport(access.repository)
  const blocker = useLeaveGuard(false, importer.isPending)

  return (
    <>
      <SectionHeading breadcrumbs={['Proyectos', 'WBS']} title="Estructura de trabajo" />
      {projects.isPending ? (
        <LoadingState label="Cargando proyectos…" />
      ) : projects.isError ? (
        <div className="empty-state">
          <InlineError>{errorMessage(projects.error)}</InlineError>
          <button className="button button-secondary" onClick={() => void projects.refetch()}>
            Reintentar
          </button>
        </div>
      ) : (
        <div className="empty-state">
          <ListTree size={28} aria-hidden="true" />
          <h2>{unavailableProject ? 'Proyecto no disponible' : 'No tienes proyectos todavía'}</h2>
          <p>
            {unavailableProject
              ? 'Selecciona un proyecto al que tengas acceso o crea uno nuevo.'
              : 'Crea un proyecto para empezar a definir su estructura de trabajo.'}
          </p>
          <div className="settings-actions justify-center">
            <Link to="/settings" className="button button-primary">
              Gestionar proyectos
            </Link>
            <button
              className="button button-secondary"
              type="button"
              onClick={() => setImportOpen(true)}
            >
              <Upload size={16} aria-hidden /> Importar WBS
            </button>
          </div>
        </div>
      )}
      {importOpen && (
        <ImportDialog
          project={null}
          saving={importer.isPending}
          runImport={importer.mutateAsync}
          onClose={() => setImportOpen(false)}
          onDone={(project) => {
            setImportOpen(false)
            selectProject(project.id)
          }}
        />
      )}
      <LeaveWarning blocker={blocker} saving={importer.isPending} />
    </>
  )
}

function WbsWorkspace({
  project,
  repository,
  mode,
  selectProject,
  focus,
}: {
  focus: string | null
  project: Project
  repository: WorkspaceRepository
  mode: WorkspaceAccess['mode']
  selectProject: (projectId: string) => void
}) {
  const { items, mutation } = useWbsData(repository, project.id)
  const importer = useStructureImport(repository)
  const tree = useMemo(() => buildTree(items.data ?? noItems), [items.data])
  const [archiveOverride, setArchived] = useState<boolean | null>(null)
  const focused = focus ? tree.find(({ item }) => item.id === focus) : undefined
  const archived = archiveOverride ?? focused?.archived ?? false
  const [selection, setSelection] = useState<WbsSelection | null>(null)
  const [expanded, setExpanded] = useState<Set<string> | null>(null)
  const [query, setQuery] = useState('')
  const [preferences, setPreferences] = useWbsViewPreferences(mode, project.id)
  const [tableFilters, setTableFilters] = useState(emptyTableFilters)
  const [tableSort, setTableSort] = useState<TableSort>(null)
  const [propertiesOpen, setPropertiesOpen] = useState(
    () => Boolean(focus) || window.innerWidth > 820,
  )
  const [draft, setDraft] = useState<Draft | null>(null)
  const [createTarget, setCreateTarget] = useState<CreateTarget | null>(null)
  const [batchDialog, setBatchDialog] = useState<BatchDialog | null>(null)
  const [dataDialog, setDataDialog] = useState<DataDialog | null>(null)
  const [context, setContext] = useState<ContextRequest | null>(null)
  const [focusRequest, setFocusRequest] = useState<PropertiesFocusRequest | null>(null)
  const [dropError, setDropError] = useState('')
  const [reloadError, setReloadError] = useState('')

  const view = useMemo(() => getTreeView(tree, archived), [tree, archived])
  const search = useMemo(() => searchTree(view.rows, query), [view.rows, query])
  const rows = useMemo(
    () => search?.rows ?? visibleRows(view.rows, expanded),
    [search, view.rows, expanded],
  )
  const activeView = preferences.view
  const tableIndex = useMemo(() => indexTable(tree), [tree])
  const tableRows = useMemo(
    () =>
      activeView === 'table'
        ? projectTableRows(view.rows, tableIndex, search?.matches, tableFilters, tableSort)
        : [],
    [activeView, view.rows, tableIndex, search, tableFilters, tableSort],
  )
  const branchFilter = tableFilters.branchId
    ? tableIndex.byId.get(tableFilters.branchId)
    : undefined
  const tableBranches =
    branchFilter && !tableIndex.childCounts.has(branchFilter.item.id)
      ? [...tableIndex.branches, branchFilter]
      : tableIndex.branches
  const displayedRows = activeView === 'table' ? tableRows : rows
  const defaultRow =
    (archiveOverride === null ? focused : undefined) ??
    view.rows.find((row) => row.item.id === demoFocusId) ??
    view.rows[0]
  const currentSelection = selection ?? {
    ids: new Set(defaultRow ? [defaultRow.item.id] : []),
    anchor: defaultRow?.item.id ?? null,
  }
  const selectedRows = tree.filter(
    ({ item, archived: isArchived }) =>
      currentSelection.ids.has(item.id) && (Boolean(draft) || isArchived === archived),
  )
  const selectedRoots =
    selectedRows.length > 1
      ? selectionRoots(tree, new Set(selectedRows.map(({ item }) => item.id)))
      : selectedRows
  const selected = selectedRows.length === 1 ? selectedRows[0] : undefined
  const values = draft?.fields ?? (selected ? getItemFields(selected.item) : null)
  const canWrite = project.role !== 'viewer'
  const busy = mutation.isPending || importer.isPending
  const editConflict = Boolean(draft && selected && selected.item.version !== draft.version)
  const updateError = mutation.variables?.action === 'update' ? mutation.error : null
  const batch = mutation.variables?.action === 'batch' ? mutation.variables.input : null
  const conflict = editConflict || isConflict(updateError)
  const editing = !createTarget && !batchDialog
  const operationError = mutation.error ? errorMessage(mutation.error) : null
  const editorError = editing
    ? reloadError ||
      (updateError ? errorMessage(updateError) : null) ||
      (editConflict ? new WorkspaceError('conflict').message : null)
    : null
  const batchFeedback = editing ? dropError || (batch ? operationError : null) : null
  const batchSuccess =
    editing && mutation.isSuccess && !dropError
      ? batch
        ? successMessages[batch.kind]
        : mutation.variables?.action === 'delete'
          ? 'Rama eliminada permanentemente.'
          : null
      : null
  const retryBatch =
    batch?.kind === 'duplicate' &&
    mutation.error instanceof WorkspaceError &&
    (mutation.error.code === 'storage' || mutation.error.code === 'database')
      ? batch
      : null
  const blocker = useLeaveGuard(Boolean(draft || createTarget || batchDialog), busy)

  function confirmDiscard() {
    return !draft || window.confirm('¿Descartar los cambios pendientes de este elemento?')
  }

  function discardDraft() {
    setDraft(null)
    setFocusRequest(null)
    setReloadError('')
    setDropError('')
    mutation.reset()
  }

  function startImport() {
    if (busy || !confirmDiscard()) return
    discardDraft()
    setDataDialog({ kind: 'import' })
  }

  function startDelete(row: TreeRow) {
    if (!archived || !row.archived || !canWrite || busy || !confirmDiscard()) return
    discardDraft()
    setDataDialog({
      kind: 'delete',
      name: row.item.name,
      input: {
        projectId: project.id,
        rootId: row.item.id,
        code: row.code,
        targets: branchRows(tree, new Set([row.item.id])).map(({ row }) => itemRevision(row.item)),
      },
    })
  }

  async function deleteBranch(input: DeleteBranch) {
    if (busy || !canWrite || !archived) return
    try {
      await mutation.mutateAsync({ action: 'delete', input })
      const removed = new Set(input.targets.map(({ itemId }) => itemId))
      const ids = new Set([...currentSelection.ids].filter((id) => !removed.has(id)))
      setSelection({
        ids,
        anchor:
          currentSelection.anchor && ids.has(currentSelection.anchor)
            ? currentSelection.anchor
            : (ids.values().next().value ?? null),
      })
      setTableFilters((current) =>
        current.branchId && removed.has(current.branchId)
          ? { ...current, branchId: null }
          : current,
      )
      setDataDialog(null)
    } catch {
      // Keep the exact branch preview until the user closes the confirmation.
    }
  }

  function applySelection(next: WbsSelection, openPanel = true) {
    if (busy) return false
    const same = next.ids.size === 1 && selected && next.ids.has(selected.item.id)
    if (!same) {
      if (!confirmDiscard()) return false
      discardDraft()
    }
    setSelection(next)
    if (openPanel && next.ids.size) setPropertiesOpen(true)
    return true
  }

  function selectVisible(checked: boolean) {
    const ids = new Set(currentSelection.ids)
    for (const { item } of displayedRows) {
      if (checked) ids.add(item.id)
      else ids.delete(item.id)
    }
    applySelection({ ids, anchor: checked ? (displayedRows[0]?.item.id ?? null) : null })
  }

  function changeView(next: WbsView) {
    setContext(null)
    setPreferences((current) => ({ ...current, view: next }))
  }

  function toggleColumn(column: TableColumn) {
    setPreferences((current) => {
      const hidden = current.hiddenColumns.includes(column)
        ? current.hiddenColumns.filter((id) => id !== column)
        : [...current.hiddenColumns, column]
      return { ...current, hiddenColumns: hidden }
    })
    if (tableSort?.column === column) setTableSort(null)
  }

  function changeArchiveView(showArchive: boolean) {
    if (busy || showArchive === archived || !confirmDiscard()) return
    discardDraft()
    setArchived(showArchive)
    setSelection(null)
    setExpanded(null)
  }

  function toggle(id: string) {
    if (search) return
    setExpanded((current) => {
      const next = new Set(current ?? view.branchIds)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const expandOnDrag = useCallback((id: string) => {
    setExpanded((current) => (current ? new Set([...current, id]) : null))
  }, [])

  function expandBranch(ids: string[], open: boolean) {
    setExpanded((current) => {
      const next = new Set(current ?? view.branchIds)
      for (const id of ids) {
        if (open) next.add(id)
        else next.delete(id)
      }
      return next
    })
  }

  function reveal(ids: string[], changed: WbsItem[]) {
    setExpanded((current) => {
      if (!current) return null
      const byId = new Map(tree.map(({ item }) => [item.id, item]))
      changed.forEach((item) => byId.set(item.id, item))
      const next = new Set(current)
      for (const id of ids) {
        let parentId = byId.get(id)?.parent_id
        for (let level = 1; parentId && level < MAX_DEPTH; level++) {
          next.add(parentId)
          parentId = byId.get(parentId)?.parent_id
        }
      }
      return next
    })
    setSelection({ ids: new Set(ids), anchor: ids[0] ?? null })
    setPropertiesOpen(true)
  }

  function startCreate(parent: TreeRow | null) {
    if (!canWrite || busy || (parent && (parent.archived || parent.depth >= MAX_DEPTH))) return
    if (!confirmDiscard()) return
    discardDraft()
    setCreateTarget({ id: crypto.randomUUID(), parent })
  }

  async function createItem(name: string) {
    if (!createTarget) return
    try {
      const saved = await mutation.mutateAsync({
        action: 'create',
        input: {
          id: createTarget.id,
          projectId: project.id,
          parentId: createTarget.parent?.item.id ?? null,
          name,
        },
      })
      setArchived(Boolean(saved[0]?.archived_at))
      reveal([createTarget.id], saved)
      setCreateTarget(null)
    } catch {
      // The dialog retains its fields and UUID to support a safe retry.
    }
  }

  function changeField(field: keyof ItemFields, value: string) {
    if (!selected) return
    setSelection({ ids: new Set([selected.item.id]), anchor: selected.item.id })
    setDraft((current) => {
      const initial = current?.initial ?? getItemFields(selected.item)
      const fields = { ...(current?.fields ?? initial), [field]: value }
      if (
        (Object.keys(fields) as (keyof ItemFields)[]).every((key) => fields[key] === initial[key])
      ) {
        return null
      }
      return { initial, fields, version: current?.version ?? selected.item.version }
    })
  }

  async function save(fields: ItemFields) {
    if (!selected || !draft || busy || !canWrite || selected.archived || conflict) return false
    setReloadError('')
    try {
      await mutation.mutateAsync({
        action: 'update',
        input: {
          projectId: project.id,
          itemId: selected.item.id,
          expectedVersion: draft.version,
          fields,
        },
      })
      setDraft(null)
      return true
    } catch {
      // Keep the original version and edits; do not retry with a newer version.
      return false
    }
  }

  async function reloadVersion() {
    if (!confirmDiscard()) return
    const result = await items.refetch()
    if (result.isSuccess) discardDraft()
    else setReloadError(errorMessage(result.error))
  }

  async function applyBatch(input: WbsBatch) {
    if (busy || !canWrite) return
    setDropError('')
    try {
      const saved = await mutation.mutateAsync({ action: 'batch', input })
      const ids = input.targets.map(({ itemId }) =>
        input.kind === 'duplicate'
          ? input.copies.find((copy) => copy.itemId === itemId)!.newId
          : itemId,
      )
      if (input.kind === 'archive' || input.kind === 'restore')
        setArchived(input.kind === 'archive')
      reveal(ids, saved)
      setBatchDialog(null)
    } catch {
      // No partial results are applied. Keep a dialog or the original duplicate request for retry.
    }
  }

  function startBatch(kind: WbsBatch['kind'], roots: TreeRow[]) {
    if (!canWrite || busy || !roots.length || !confirmDiscard()) return
    discardDraft()
    if (kind === 'duplicate') {
      void applyBatch({
        kind,
        projectId: project.id,
        targets: roots.map(({ item }) => itemRevision(item)),
        copies: prepareCopies(tree, new Set(roots.map(({ item }) => item.id))),
      })
    } else setBatchDialog({ kind, roots })
  }

  function move(roots: TreeRow[], destination: MoveDestination) {
    void applyBatch({
      kind: 'move',
      projectId: project.id,
      targets: roots.map(({ item }) => itemRevision(item)),
      destination,
    })
  }

  function closeBatch() {
    setBatchDialog(null)
    mutation.reset()
  }

  function openContext(request: ContextRequest) {
    if (!editing || busy) return
    if (
      !currentSelection.ids.has(request.id) &&
      !applySelection({ ids: new Set([request.id]), anchor: request.id })
    )
      return
    setContext(request)
  }

  const contextRow = context && view.rows.find(({ item }) => item.id === context.id)
  const contextBranchIds = contextRow
    ? branchRows(tree, new Set([contextRow.item.id]))
        .map(({ row }) => row.item.id)
        .filter((id) => view.branchIds.has(id))
    : []

  const activeCount = tree.filter((row) => !row.archived).length
  const archiveCount = tree.length - activeCount
  const selectedIds = new Set(selectedRows.map(({ item }) => item.id))
  const bulkProblem = selectedRows.length > 1 ? archiveProblem(selectedRoots, archived) : null
  const actions: WbsViewActions = {
    selectedIds,
    onSelect: (id, mode) =>
      applySelection(changeSelection(currentSelection, displayedRows, id, mode)),
    onSelectAll: () =>
      applySelection({
        ids: new Set(displayedRows.map(({ item }) => item.id)),
        anchor: displayedRows[0]?.item.id ?? null,
      }),
    onClear: () => applySelection({ ids: new Set(), anchor: null }, false),
    onContext: openContext,
  }

  return (
    <div className="module-page">
      <SectionHeading
        breadcrumbs={[project.name, 'WBS']}
        title="Estructura de trabajo"
        actions={
          <>
            {editing && (draft || editorError || busy) && (
              <div className="section-save">
                <SaveStatus dirty={Boolean(draft)} error={Boolean(editorError)} saving={busy} />
              </div>
            )}
            {canWrite && (
              <button
                className="button button-primary new-item"
                disabled={busy || !items.data}
                onClick={() => startCreate(null)}
              >
                <Plus size={18} aria-hidden="true" /> Nuevo elemento
              </button>
            )}
          </>
        }
      />
      <WbsToolbar
        view={activeView}
        onView={changeView}
        propertiesOpen={propertiesOpen}
        openProperties={() => setPropertiesOpen(true)}
        query={query}
        onSearch={setQuery}
        onImport={startImport}
        onExport={() => setDataDialog({ kind: 'export', scope: 'project' })}
        onHistory={() => setDataDialog({ kind: 'history' })}
        toolsDisabled={busy}
      />

      <div className={`wbs-split ${propertiesOpen ? 'properties-open' : ''}`}>
        <WbsPane
          activeView={activeView}
          archived={archived}
          matches={activeView === 'table' ? undefined : search?.matches}
          counts={{ active: activeCount, archived: archiveCount }}
          busy={busy}
          onArchiveView={changeArchiveView}
          tools={
            activeView === 'table' ? (
              <WbsTableColumns
                hiddenColumns={preferences.hiddenColumns}
                onToggleColumn={toggleColumn}
                count={tableRows.length}
              />
            ) : (
              <div className="tree-expand">
                {activeView === 'diagram' && (
                  <select
                    className="wbs-view-select"
                    aria-label="Orientación del diagrama"
                    value={preferences.direction}
                    onChange={(event) => {
                      const direction =
                        event.currentTarget.value === 'horizontal' ? 'horizontal' : 'vertical'
                      setPreferences((current) => ({ ...current, direction }))
                    }}
                  >
                    <option value="vertical">Vertical</option>
                    <option value="horizontal">Horizontal</option>
                  </select>
                )}
                {activeView === 'diagram' && (
                  <select
                    className="wbs-view-select"
                    aria-label="Estilo de líneas"
                    value={preferences.lineStyle}
                    onChange={(event) => {
                      const lineStyle =
                        event.currentTarget.value === 'straight' ? 'straight' : 'curved'
                      setPreferences((current) => ({ ...current, lineStyle }))
                    }}
                  >
                    <option value="curved">Curvas</option>
                    <option value="straight">Rectas</option>
                  </select>
                )}
                <WbsBranchControls
                  expanded={expanded}
                  disabled={Boolean(search) || !view.branchIds.size}
                  onExpandAll={(open) => setExpanded(open ? null : new Set())}
                />
              </div>
            )
          }
          filters={
            activeView === 'table' && (
              <WbsTableTools
                branches={tableBranches}
                filters={tableFilters}
                onFilters={setTableFilters}
              />
            )
          }
          load={{
            pending: items.isPending,
            fetching: items.isFetching,
            hasData: Boolean(items.data),
            error: items.isError ? errorMessage(items.error) : null,
            retry: () => void items.refetch(),
          }}
          feedback={{
            error: batchFeedback,
            success: batchSuccess,
            retryDuplicate: retryBatch
              ? () => {
                  if (!confirmDiscard()) return
                  discardDraft()
                  void applyBatch(retryBatch)
                }
              : undefined,
            dismiss: () => {
              setDropError('')
              if (batch) mutation.reset()
            },
          }}
        >
          {activeView === 'tree' && (
            <WbsTreePane
              tree={{
                ...actions,
                rows,
                expanded: search ? null : expanded,
                archived,
                matches: search?.matches,
                onToggle: toggle,
              }}
              drag={{
                enabled: canWrite && !busy && !archived,
                tree,
                onExpand: expandOnDrag,
                getRoots: (id) =>
                  selectedIds.has(id) ? selectedRoots : tree.filter(({ item }) => item.id === id),
                onMove: (roots, destination) => {
                  if (!canWrite || busy || !confirmDiscard()) return
                  discardDraft()
                  move(roots, destination)
                },
                onInvalidDrop: (problem) => setDropError(new WorkspaceError(problem).message),
              }}
              canWrite={canWrite}
            />
          )}
          {activeView === 'diagram' && (
            <Suspense fallback={<LoadingState label="Cargando el diagrama…" />}>
              <WbsDiagram
                {...actions}
                rows={rows}
                viewRows={view.rows}
                direction={preferences.direction}
                lineStyle={preferences.lineStyle}
                expanded={expanded}
                matches={search?.matches}
                archived={archived}
                projectName={project.name}
                onToggle={toggle}
                onSelectArea={(ids) =>
                  applySelection({
                    ids,
                    anchor: rows.find(({ item }) => ids.has(item.id))?.item.id ?? null,
                  })
                }
              />
            </Suspense>
          )}
          {activeView === 'table' && (
            <WbsTable
              rows={tableRows}
              actions={actions}
              preferences={preferences}
              archived={archived}
              canWrite={canWrite}
              busy={busy}
              sort={tableSort}
              onSort={(column) => setTableSort((current) => nextTableSort(current, column))}
              onToggleVisible={selectVisible}
              onResize={(column, width) =>
                setPreferences((current) => ({
                  ...current,
                  widths: { ...current.widths, [column]: width },
                }))
              }
              onStartName={(id) => applySelection({ ids: new Set([id]), anchor: id }, false)}
              onText={(id, field) => {
                if (applySelection({ ids: new Set([id]), anchor: id })) setFocusRequest({ field })
              }}
              nameDraft={
                selected && values && !selected.archived
                  ? {
                      id: selected.item.id,
                      fields: values,
                      dirty: Boolean(draft),
                      conflict,
                      error: propertiesOpen ? null : editorError,
                      refreshing: items.isFetching,
                      onChange: (name) => changeField('name', name),
                      onSave: save,
                      onReload: () => void reloadVersion(),
                    }
                  : null
              }
            />
          )}
        </WbsPane>
        {propertiesOpen && (
          <PropertiesPanel
            row={selected}
            values={values}
            canWrite={canWrite}
            dirty={Boolean(draft)}
            saving={busy}
            conflict={editing && conflict}
            error={editorError}
            refreshing={items.isFetching}
            focusRequest={focusRequest}
            onHistory={
              selected ? () => setDataDialog({ kind: 'history', item: selected.item }) : undefined
            }
            references={
              selected && (
                <div key={selected.item.id}>
                  <ReferencesSection
                    repository={repository}
                    projectId={project.id}
                    itemId={selected.item.id}
                    canEdit={canWrite && !selected.archived}
                    itemBusy={busy}
                  />
                  <RelatedTasks
                    repository={repository}
                    projectId={project.id}
                    kind="wbs"
                    id={selected.item.id}
                  />
                </div>
              )
            }
            bulk={
              selectedRows.length > 1
                ? {
                    count: selectedRows.length,
                    hidden:
                      selectedRows.length -
                      displayedRows.filter(({ item }) => selectedIds.has(item.id)).length,
                    onMove: archived ? undefined : () => startBatch('move', selectedRoots),
                    onDuplicate: archived
                      ? undefined
                      : () => startBatch('duplicate', selectedRoots),
                    archive: {
                      restore: archived,
                      run: () => startBatch(archived ? 'restore' : 'archive', selectedRoots),
                      reason: bulkProblem ? new WorkspaceError(bulkProblem).message : undefined,
                    },
                  }
                : undefined
            }
            onClose={() => {
              setPropertiesOpen(false)
              setFocusRequest(null)
            }}
            onChange={changeField}
            onSave={(fields) => void save(fields)}
            onReload={() => void reloadVersion()}
            onAddChild={() => startCreate(selected ?? null)}
            onArchive={() => startBatch(archived ? 'restore' : 'archive', selectedRoots)}
          />
        )}
      </div>

      {context && contextRow && (
        <WbsMenu
          request={context}
          row={contextRow}
          canWrite={canWrite}
          multiple={selectedRows.length > 1}
          archiveProblem={archiveProblem(selectedRoots, archived)}
          branch={
            activeView === 'table'
              ? undefined
              : {
                  ids: contextBranchIds,
                  expanded,
                  searching: Boolean(search),
                  toggle: (open) => expandBranch(contextBranchIds, open),
                }
          }
          onCreate={() => startCreate(contextRow)}
          onEdit={(selectName) => {
            setPropertiesOpen(true)
            setFocusRequest({ selectName })
          }}
          onBatch={(kind) => startBatch(kind, selectedRoots)}
          onExport={() => setDataDialog({ kind: 'export', scope: 'selection' })}
          onHistory={() => setDataDialog({ kind: 'history', item: selected?.item })}
          onDelete={archived ? () => startDelete(contextRow) : undefined}
          onClose={() => setContext(null)}
        />
      )}
      {createTarget && (
        <CreateItemDialog
          target={createTarget}
          busy={busy}
          error={operationError}
          onClose={() => {
            setCreateTarget(null)
            mutation.reset()
          }}
          onCreate={(name) => void createItem(name)}
        />
      )}
      {batchDialog?.kind === 'move' && (
        <MoveDialog
          tree={tree}
          roots={batchDialog.roots}
          busy={busy}
          error={operationError}
          conflict={isConflict(mutation.error)}
          onClose={closeBatch}
          onMove={(destination) => move(batchDialog.roots, destination)}
        />
      )}
      {batchDialog && batchDialog.kind !== 'move' && (
        <ArchiveDialog
          roots={batchDialog.roots}
          archive={batchDialog.kind === 'archive'}
          busy={busy}
          error={operationError}
          conflict={isConflict(mutation.error)}
          onClose={closeBatch}
          onConfirm={() => {
            if (batchDialog.kind === 'move') return
            void applyBatch({
              kind: batchDialog.kind,
              projectId: project.id,
              targets: batchDialog.roots.map(({ item }) => itemRevision(item)),
            })
          }}
        />
      )}
      {dataDialog?.kind === 'history' && (
        <HistoryDialog
          repository={repository}
          projectId={project.id}
          item={dataDialog.item}
          onClose={() => setDataDialog(null)}
        />
      )}
      {dataDialog?.kind === 'delete' && (
        <DeleteBranchDialog
          name={dataDialog.name}
          code={dataDialog.input.code}
          count={dataDialog.input.targets.length}
          error={operationError}
          conflict={isConflict(mutation.error)}
          busy={busy}
          onClose={() => {
            setDataDialog(null)
            mutation.reset()
          }}
          onConfirm={() => void deleteBranch(dataDialog.input)}
        />
      )}
      {dataDialog?.kind === 'export' && (
        <ExportDialog
          repository={repository}
          project={project}
          selectedIds={selectedIds}
          filteredIds={(activeView === 'table'
            ? tableRows
            : view.rows.filter(({ item }) => !search || search.matches.has(item.id))
          ).map(({ item }) => item.id)}
          initialScope={dataDialog.scope}
          onClose={() => setDataDialog(null)}
        />
      )}
      {dataDialog?.kind === 'import' && (
        <ImportDialog
          project={project}
          target={selected}
          saving={importer.isPending}
          runImport={importer.mutateAsync}
          onClose={() => setDataDialog(null)}
          onDone={(destination) => {
            setDataDialog(null)
            if (destination.id !== project.id) selectProject(destination.id)
          }}
        />
      )}
      <LeaveWarning blocker={blocker} saving={busy} />
    </div>
  )
}
