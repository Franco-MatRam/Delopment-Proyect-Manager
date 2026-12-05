import {
  createContext,
  memo,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import type { KeyboardEvent } from 'react'
import {
  Background,
  BaseEdge,
  Controls,
  Handle,
  MiniMap,
  Panel,
  Position,
  ReactFlow,
  SelectionMode as FlowSelectionMode,
  useReactFlow,
} from '@xyflow/react'
import type {
  AriaLabelConfig,
  EdgeProps,
  FitViewOptions,
  Node,
  NodeProps,
  OnNodesChange,
} from '@xyflow/react'
import { ChevronLeft, ChevronRight, Ellipsis, FolderRoot } from 'lucide-react'
import { IconButton } from '../../../components/ui/IconButton'
import {
  DIAGRAM_NODE_HEIGHT,
  DIAGRAM_NODE_WIDTH,
  layoutDiagram,
  PROJECT_NODE_ID,
} from '../diagram-layout'
import type { DiagramDirection } from '../diagram-layout'
import type { WbsViewPreferences } from '../view-preferences'
import { levelLabels } from '../model'
import { contextRequest, selectionMode } from '../selection'
import type { WbsViewActions } from '../selection'
import type { VisibleTreeRow } from '../tree'
import '@xyflow/react/dist/style.css'

type DiagramNode = Node<
  {
    name: string
    code?: string
    depth?: number
    childCount: number
    expanded: boolean
    match: boolean
    canToggle: boolean
  },
  'wbs'
>

type NodeActions = Pick<WbsViewActions, 'onContext'> & { onToggle: (id: string) => void }
const DiagramActions = createContext<NodeActions | null>(null)

const WbsNode = memo(function WbsNode({
  id,
  data,
  selected,
  sourcePosition,
  targetPosition,
}: NodeProps<DiagramNode>) {
  const actions = useContext(DiagramActions)
  const level = data.depth ? levelLabels[data.depth - 1] : 'Proyecto'
  const childrenLabel = `${data.childCount} ${data.childCount === 1 ? 'subelemento directo' : 'subelementos directos'}`
  return (
    <div
      className={`diagram-node ${data.depth ? `level-${data.depth}` : 'diagram-root'}`}
      data-match={data.match || undefined}
      data-selected={selected || undefined}
    >
      {data.depth && <Handle type="target" position={targetPosition!} isConnectable={false} />}
      <Handle type="source" position={sourcePosition!} isConnectable={false} />
      <div className="diagram-node-meta">
        {data.code ? (
          <span className="tree-code">{data.code}</span>
        ) : (
          <FolderRoot size={13} aria-hidden="true" />
        )}
        <span className="diagram-level" title={level}>
          {level}
        </span>
        {data.childCount > 0 &&
          (data.canToggle ? (
            <button
              type="button"
              className="diagram-branch nokey nopan"
              aria-label={`${data.expanded ? 'Contraer' : 'Expandir'} ${data.name}`}
              aria-expanded={data.expanded}
              title={childrenLabel}
              onClick={(event) => {
                event.stopPropagation()
                actions?.onToggle(id)
              }}
            >
              <ChevronRight size={13} aria-hidden="true" />
              {data.childCount}
            </button>
          ) : (
            <span className="diagram-branch" title={childrenLabel} aria-label={childrenLabel}>
              {data.childCount}
            </span>
          ))}
      </div>
      <div className="diagram-node-main">
        <span className="diagram-node-name" title={data.name}>
          {data.name}
        </span>
        {data.depth && (
          <IconButton
            className="diagram-node-menu nokey nopan"
            label={`Acciones de ${data.name}`}
            aria-haspopup="menu"
            onClick={(event) => {
              event.stopPropagation()
              actions?.onContext(contextRequest(id, event.currentTarget))
            }}
          >
            <Ellipsis size={17} aria-hidden="true" />
          </IconButton>
        )}
      </div>
    </div>
  )
})

const nodeTypes = { wbs: WbsNode }

function OrthogonalEdge({ id, sourceX, sourceY, targetX, targetY, sourcePosition }: EdgeProps) {
  const horizontal = sourcePosition === Position.Right
  // Siblings share the same lane because their parent port and depth gap are equal.
  const lane = horizontal ? sourceX + (targetX - sourceX) / 3 : sourceY + (targetY - sourceY) / 3
  const path = horizontal
    ? `M ${sourceX} ${sourceY} H ${lane} V ${targetY} H ${targetX}`
    : `M ${sourceX} ${sourceY} V ${lane} H ${targetX} V ${targetY}`
  return <BaseEdge id={id} path={path} interactionWidth={0} />
}

const edgeTypes = { orthogonal: OrthogonalEdge }
const minZoom = 0.01
// The supplied graph contains only visible nodes, with fixed dimensions known before measurement.
const fitOptions = {
  minZoom,
  maxZoom: 1.1,
  padding: { top: '18px', right: '24px', bottom: '108px', left: '24px' },
  includeHiddenNodes: true,
} satisfies FitViewOptions<DiagramNode>
const edgeOptions = {
  selectable: false,
  focusable: false,
  deletable: false,
  interactionWidth: 0,
  domAttributes: { 'aria-hidden': true },
}
const ariaLabels: Partial<AriaLabelConfig> = {
  'node.a11yDescription.default':
    'Pulsa Intro para seleccionar o Mayús + F10 para abrir las acciones.',
  'edge.a11yDescription.default': 'Conexión entre un elemento superior y su subelemento.',
  'controls.ariaLabel': 'Controles del diagrama',
  'controls.zoomIn.ariaLabel': 'Acercar',
  'controls.zoomOut.ariaLabel': 'Alejar',
  'controls.fitView.ariaLabel': 'Ajustar vista al contenido',
  'minimap.ariaLabel': 'Minimapa del WBS',
  'handle.ariaLabel': 'Conexión jerárquica',
}

type Props = WbsViewActions & {
  rows: VisibleTreeRow[]
  viewRows: VisibleTreeRow[]
  direction: DiagramDirection
  lineStyle: WbsViewPreferences['lineStyle']
  expanded: ReadonlySet<string> | null
  matches?: ReadonlySet<string>
  archived: boolean
  projectName: string
  onToggle: (id: string) => void
  onSelectArea: (ids: ReadonlySet<string>) => void
}

export default function WbsDiagram({
  rows,
  viewRows,
  direction,
  lineStyle,
  expanded,
  matches,
  archived,
  projectName,
  selectedIds,
  onSelect,
  onSelectAll,
  onClear,
  onToggle,
  onContext,
  onSelectArea,
}: Props) {
  const layout = useMemo(
    () => layoutDiagram(rows, viewRows, direction),
    [rows, viewRows, direction],
  )
  const [preview, setPreview] = useState<ReadonlySet<string> | null>(null)
  const selecting = useRef<ReadonlySet<string> | null>(null)
  const nodeActions = useMemo(() => ({ onToggle, onContext }), [onToggle, onContext])
  const vertical = direction === 'vertical'
  const edges = useMemo(
    () =>
      layout.edges.map((edge) => ({
        ...edge,
        type: lineStyle === 'straight' ? 'orthogonal' : 'default',
      })),
    [layout.edges, lineStyle],
  )
  const graphNodes = useMemo<DiagramNode[]>(
    () =>
      layout.entries.map(({ id, row, position, childCount }) => ({
        id,
        position,
        type: 'wbs',
        width: DIAGRAM_NODE_WIDTH,
        height: DIAGRAM_NODE_HEIGHT,
        selectable: Boolean(row),
        focusable: Boolean(row),
        deletable: false,
        ariaRole: 'group',
        ariaLabel: row ? `${row.code} ${row.item.name}` : `Proyecto ${projectName}`,
        targetPosition: vertical ? Position.Top : Position.Left,
        sourcePosition: vertical ? Position.Bottom : Position.Right,
        data: {
          name: row?.item.name ?? projectName,
          code: row?.code,
          depth: row?.depth,
          childCount,
          expanded: !expanded || expanded.has(id),
          match: matches?.has(id) ?? false,
          canToggle: Boolean(row) && childCount > 0 && !matches,
        },
      })),
    [layout.entries, projectName, vertical, expanded, matches],
  )
  const nodes = useMemo(
    () =>
      graphNodes.map((node) => {
        const selected = (preview ?? selectedIds).has(node.id)
        return {
          ...node,
          selected,
          domAttributes: {
            'aria-roledescription': 'nodo WBS',
            'aria-description': selected ? 'Seleccionado' : undefined,
          },
        }
      }),
    [graphNodes, preview, selectedIds],
  )

  // Flow handles the Shift-drag gesture; only commit its transient selection on release.
  const onNodesChange: OnNodesChange<DiagramNode> = (changes) => {
    if (!selecting.current) return
    const next = new Set(selecting.current)
    let changed = false
    for (const change of changes) {
      if (change.type !== 'select' || change.id === PROJECT_NODE_ID) continue
      if (change.selected) next.add(change.id)
      else next.delete(change.id)
      changed = true
    }
    if (changed) {
      selecting.current = next
      setPreview(next)
    }
  }

  function stopSelecting() {
    selecting.current = null
    setPreview(null)
  }

  function handleKey(event: KeyboardEvent<HTMLDivElement>) {
    const origin = event.target
    if (!(origin instanceof HTMLElement) || event.nativeEvent.isComposing) return
    const id = origin.classList.contains('react-flow__node') ? origin.dataset.id : undefined
    if (!id || id === PROJECT_NODE_ID) return

    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a') onSelectAll()
    else if (event.key === 'Escape') onClear()
    else if ((event.shiftKey && event.key === 'F10') || event.key === 'ContextMenu') {
      onContext(contextRequest(id, origin))
    } else if (event.key === 'Enter' || event.key === ' ') onSelect(id, selectionMode(event))
    else return
    event.preventDefault()
    event.stopPropagation()
  }

  return (
    <DiagramActions.Provider value={nodeActions}>
      <div
        className="diagram-canvas"
        onKeyDownCapture={handleKey}
        onPointerCancelCapture={stopSelecting}
      >
        <ReactFlow<DiagramNode>
          aria-label={archived ? 'Diagrama archivado' : 'Diagrama activo'}
          ariaLabelConfig={ariaLabels}
          colorMode="dark"
          nodes={nodes}
          nodeTypes={nodeTypes}
          edges={edges}
          edgeTypes={edgeTypes}
          defaultEdgeOptions={edgeOptions}
          minZoom={minZoom}
          maxZoom={2}
          fitView
          fitViewOptions={fitOptions}
          nodesDraggable={false}
          nodesConnectable={false}
          edgesFocusable={false}
          edgesReconnectable={false}
          deleteKeyCode={null}
          connectOnClick={false}
          selectNodesOnDrag={false}
          selectionMode={FlowSelectionMode.Partial}
          multiSelectionKeyCode={['Control', 'Meta']}
          onNodeClick={(event, node) => {
            if (node.id !== PROJECT_NODE_ID) onSelect(node.id, selectionMode(event))
          }}
          onNodeContextMenu={(event, node) => {
            event.preventDefault()
            if (node.id !== PROJECT_NODE_ID && event.currentTarget instanceof HTMLElement) {
              event.currentTarget.focus({ preventScroll: true })
              onContext(contextRequest(node.id, event.currentTarget, event))
            }
          }}
          onPaneClick={onClear}
          onSelectionStart={() => {
            selecting.current = new Set(
              rows.filter(({ item }) => selectedIds.has(item.id)).map(({ item }) => item.id),
            )
          }}
          onNodesChange={onNodesChange}
          onSelectionEnd={() => {
            if (selecting.current) onSelectArea(selecting.current)
            stopSelecting()
          }}
        >
          <Background gap={18} size={1.2} color="var(--line-strong)" />
          <DiagramNavigation
            direction={direction}
            archived={archived}
            matches={matches}
            entries={layout.entries}
          />
          <MiniMap<DiagramNode>
            style={{ width: 138, height: 84 }}
            pannable
            zoomable
            nodeColor={(node) =>
              node.data.depth ? `var(--level-${node.data.depth})` : 'var(--accent)'
            }
            nodeStrokeColor={(node) => (node.selected ? 'var(--text)' : 'transparent')}
            nodeStrokeWidth={5}
            bgColor="var(--toolbar)"
            maskColor="rgb(12 18 27 / 62%)"
            maskStrokeColor="var(--selected-line)"
            maskStrokeWidth={1}
            nodeBorderRadius={4}
          />
          {!rows.length && (
            <Panel position="top-center" className="diagram-empty">
              {matches
                ? 'No hay coincidencias'
                : archived
                  ? 'No hay elementos archivados'
                  : 'La estructura está vacía'}
            </Panel>
          )}
        </ReactFlow>
      </div>
    </DiagramActions.Provider>
  )
}

function DiagramNavigation({
  direction,
  archived,
  matches,
  entries,
}: {
  direction: DiagramDirection
  archived: boolean
  matches?: ReadonlySet<string>
  entries: ReturnType<typeof layoutDiagram>['entries']
}) {
  const { fitView, setCenter, viewportInitialized } = useReactFlow<DiagramNode>()
  const ids = useMemo(() => Array.from(matches ?? []), [matches])
  const [focus, setFocus] = useState<{ matches?: ReadonlySet<string>; index: number }>({ index: 0 })
  const index = focus.matches === matches ? focus.index : 0
  const match = entries.find(({ id }) => id === ids[index])?.position
  const searching = Boolean(matches)
  const focusMatch = useCallback(() => {
    if (match)
      void setCenter(match.x + DIAGRAM_NODE_WIDTH / 2, match.y + DIAGRAM_NODE_HEIGHT / 2, {
        zoom: 1.2,
      })
  }, [match, setCenter])

  useEffect(() => {
    if (!viewportInitialized) return
    if (match) focusMatch()
    else void fitView(fitOptions)
  }, [match, focusMatch, direction, archived, searching, fitView, viewportInitialized])

  return (
    <>
      <Controls showInteractive={false} orientation="horizontal" fitViewOptions={fitOptions} />
      {ids.length > 0 && (
        <Panel position="top-left" className="diagram-search-nav">
          <IconButton
            label="Enfocar coincidencia anterior"
            disabled={ids.length < 2}
            onClick={() => setFocus({ matches, index: (index + ids.length - 1) % ids.length })}
          >
            <ChevronLeft size={15} aria-hidden="true" />
          </IconButton>
          <button
            type="button"
            className="diagram-search-index"
            title="Enfocar coincidencia actual"
            aria-label={`Enfocar coincidencia ${index + 1} de ${ids.length}`}
            onClick={focusMatch}
          >
            {index + 1} / {ids.length}
          </button>
          <IconButton
            label="Enfocar coincidencia siguiente"
            disabled={ids.length < 2}
            onClick={() => setFocus({ matches, index: (index + 1) % ids.length })}
          >
            <ChevronRight size={15} aria-hidden="true" />
          </IconButton>
        </Panel>
      )}
    </>
  )
}
