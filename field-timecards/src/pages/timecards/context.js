import { createContext, useContext } from 'react';

// Lets the open card ask the pinned list to refresh after a status change.
export const WorkspaceCtx = createContext({ refreshList: () => {} });
export const useWorkspace = () => useContext(WorkspaceCtx);
