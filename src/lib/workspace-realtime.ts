export type WorkspaceSignal = 'projects' | 'wbs' | 'roadmap' | 'resync'

export type SubscribeWorkspace = (
  target: { projectId: string } | { userId: string },
  onSignal: (signal: WorkspaceSignal) => void,
  onStatus: (ready: boolean) => void,
) => () => void
