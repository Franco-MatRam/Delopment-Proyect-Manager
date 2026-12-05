// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { PropertiesPanel } from '../src/features/wbs/components/PropertiesPanel'
import { WbsTree } from '../src/features/wbs/components/WbsTree'
import { getItemFields } from '../src/features/wbs/model'
import { buildTree, getTreeView } from '../src/features/wbs/tree'
import { createDemoSeed, demoFocusId } from '../src/lib/demo/seed'

afterEach(cleanup)

it('supports keyboard traversal, expansion, and explicit selection', () => {
  const { rows } = getTreeView(buildTree(createDemoSeed().items), false)
  const onSelect = vi.fn()
  const onToggle = vi.fn()
  const onSelectAll = vi.fn()
  const onClear = vi.fn()
  const onContext = vi.fn()
  render(
    <WbsTree
      rows={rows}
      selectedIds={new Set()}
      expanded={null}
      archived={false}
      matches={undefined}
      onSelect={onSelect}
      onSelectAll={onSelectAll}
      onClear={onClear}
      onToggle={onToggle}
      onContext={onContext}
    />,
  )
  const parent = screen.getByRole('treeitem', { name: '01 Diseño de la solución' })
  fireEvent.keyDown(parent, { key: 'ArrowRight' })
  const child = screen.getByRole('treeitem', { name: '01.01 Arquitectura de la aplicación' })
  expect(document.activeElement).toBe(child)
  fireEvent.keyDown(child, { key: 'Enter' })
  expect(onSelect).toHaveBeenCalledWith(rows[1]!.item.id, 'replace')
  fireEvent.keyDown(child, { key: 'ArrowLeft' })
  expect(onToggle).toHaveBeenCalledWith(rows[1]!.item.id)
  fireEvent.click(child, { ctrlKey: true })
  expect(onSelect).toHaveBeenLastCalledWith(rows[1]!.item.id, 'toggle')
  fireEvent.keyDown(child, { key: 'A', ctrlKey: true })
  fireEvent.keyDown(child, { key: 'Escape' })
  fireEvent.keyDown(child, { key: 'F10', shiftKey: true })
  expect(onSelectAll).toHaveBeenCalledOnce()
  expect(onClear).toHaveBeenCalledOnce()
  expect(onContext).toHaveBeenCalledWith(expect.objectContaining({ id: rows[1]!.item.id }))
  fireEvent.keyDown(
    screen.getByRole('button', { name: 'Contraer Arquitectura de la aplicación' }),
    {
      key: 'a',
      ctrlKey: true,
    },
  )
  expect(onSelectAll).toHaveBeenCalledOnce()
})

it('keeps viewer properties readable without enabling mutations', () => {
  const row = buildTree(createDemoSeed().items).find((row) => row.item.id === demoFocusId)!
  const noop = vi.fn()
  render(
    <PropertiesPanel
      row={row}
      values={getItemFields(row.item)}
      canWrite={false}
      dirty={false}
      saving={false}
      conflict={false}
      error={null}
      refreshing={false}
      onClose={noop}
      onChange={noop}
      onSave={noop}
      onReload={noop}
      onAddChild={noop}
      onArchive={noop}
    />,
  )
  expect(screen.getByText('Solo lectura')).toBeTruthy()
  expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Nombre' }).readOnly).toBe(true)
  expect(screen.queryByRole('button', { name: 'Guardar' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Archivar' })).toBeNull()
})
