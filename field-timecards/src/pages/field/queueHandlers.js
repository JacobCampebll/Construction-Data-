// How each kind of unsent Field App item is sent once the iPad is back online (FB-QUEUE).
// The same writes the page would have made; no server change.
import { photoCall } from '../card/DiaryTab.jsx';
import { getPhoto, deletePhoto, blobToBase64 } from '../../lib/fieldQueue.js';

const must = ({ error }) => { if (error) throw error; };

export const QUEUE_HANDLERS = {
  async diary(item, db) {
    must(await db.from('time_card').update({ diary: item.payload.diary }).eq('id', item.payload.card_id));
  },
  async photo(item) {
    const blob = await getPhoto(item.payload.key);
    if (!blob) return; // already sent from another tab
    const data = await blobToBase64(blob);
    await photoCall('POST', '', { card_id: item.payload.card_id, data, content_type: blob.type || 'image/jpeg', caption: item.payload.caption || null });
    await deletePhoto(item.payload.key);
  },
  async material(item, db) {
    must(await db.from('card_material').insert(item.payload.row));
  },
  async sub(item, db) {
    must(await db.from('card_sub').insert(item.payload.row));
  },
};

// Safety reports written while offline (Near Miss, Incident, Meeting send): the same insert / update.
Object.assign(QUEUE_HANDLERS, {
  async near_miss(item, db) {
    must(await db.from('safety_incident').insert(item.payload.row));
  },
  async incident(item, db) {
    if (item.payload.id) must(await db.from('safety_incident').update(item.payload.row).eq('id', item.payload.id));
    else must(await db.from('safety_incident').insert(item.payload.row));
  },
  async meeting(item, db) {
    must(await db.from('safety_meeting').update(item.payload.row).eq('id', item.payload.id));
  },
  async attendee(item, db) {
    must(await db.from('safety_meeting_attendee').update(item.payload.row).eq('id', item.payload.id));
  },
});
