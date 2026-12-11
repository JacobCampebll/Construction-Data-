import { createContext, useContext } from 'react';

/*
 * Field App state shared by every /field page: the job and day being worked on, the unsent
 * queue, when the data was last refreshed, and refresh(). refreshKey changes on every refresh
 * so pages can reload.
 */
export const FieldCtx = createContext(null);
const FALLBACK = {
  job: null, date: '', setJob() {}, setDate() {}, queue: [], refreshedAt: 0, refreshKey: 0, refresh() {}, flush: async () => ({ sent: 0, failed: 0, total: 0 }),
  notify() {}, view: 'grid', setView() {}, layout: 'landscape', myJobs: null, openSettings() {}, openRefresh() {},
};
export const useField = () => useContext(FieldCtx) || FALLBACK;
