import { describe, it, expect, beforeEach, vi } from 'vitest';
import * as q from '../fieldQueue.js';

beforeEach(() => { localStorage.clear(); q.clear(); });

describe('fieldQueue (A9, FB-QUEUE)', () => {
  it('enqueues into taccon.field.queue and counts by kind / job / date', () => {
    q.enqueue({ kind: 'diary', job: '100800', date: '2026-12-10', payload: { card_id: 'c1', diary: 'x' } });
    q.enqueue({ kind: 'material', job: '100800', date: '2026-12-09', payload: {} });
    q.enqueue({ kind: 'diary', job: '226436', date: '2026-12-10', payload: {} });
    expect(JSON.parse(localStorage.getItem(q.QUEUE_KEY))).toHaveLength(3);
    expect(q.count()).toBe(3);
    expect(q.count({ kind: 'diary' })).toBe(2);
    expect(q.count({ job: '100800' })).toBe(2);
    expect(q.count({ job: '100800', date: '2026-12-10' })).toBe(1);
  });

  it('flush sends oldest first and removes what was sent', async () => {
    q.enqueue({ kind: 'diary', createdAt: '2026-12-10T10:00:02Z', payload: { n: 2 } });
    q.enqueue({ kind: 'diary', createdAt: '2026-12-10T10:00:01Z', payload: { n: 1 } });
    const order = [];
    const progress = vi.fn();
    const res = await q.flush({}, { diary: async (item) => { order.push(item.payload.n); } }, progress);
    expect(order).toEqual([1, 2]);
    expect(res).toEqual({ sent: 2, failed: 0, total: 2 });
    expect(q.count()).toBe(0);
    expect(progress).toHaveBeenLastCalledWith({ sent: 2, failed: 0, total: 2 });
  });

  it('a failure keeps the item with lastError and tries', async () => {
    q.enqueue({ kind: 'diary', payload: {} });
    q.enqueue({ kind: 'photo', payload: {} });
    const res = await q.flush({}, { diary: async () => { throw new Error('no grant'); }, photo: async () => {} });
    expect(res).toEqual({ sent: 1, failed: 1, total: 2 });
    const [left] = q.list();
    expect(left.kind).toBe('diary');
    expect(left.lastError).toBe('no grant');
    expect(left.tries).toBe(1);
  });

  it('subscribe fires on every change', () => {
    const fn = vi.fn();
    const off = q.subscribe(fn);
    q.enqueue({ kind: 'diary', payload: {} });
    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn.mock.calls[0][0]).toHaveLength(1);
    off();
    q.enqueue({ kind: 'diary', payload: {} });
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('isNetworkError: offline or a failed fetch, not a database refusal', () => {
    expect(q.isNetworkError(new TypeError('Failed to fetch'), { onLine: true })).toBe(true);
    expect(q.isNetworkError(new Error('permission denied'), { onLine: true })).toBe(false);
    expect(q.isNetworkError(new Error('anything'), { onLine: false })).toBe(true);
  });

  it('base64 round trip for queued photos', async () => {
    const blob = q.base64ToBlob(btoa('hello'), 'image/jpeg');
    expect(blob.type).toBe('image/jpeg');
    expect(await q.blobToBase64(blob)).toBe(btoa('hello'));
  });
});
