// Cross-device sync against the mu_sync table (see supabase/schema.sql).
// Ported from Read Later's engine: one row per clip (tombstoned deletes so
// they propagate), the category set as a single meta document, fingerprint
// dirty-tracking so no call-site announces edits, server-stamped updated_at
// so last-write-wins never trusts a device clock. First login with an empty
// account is the auto-import case: everything local is dirty, everything
// uploads.

const TABLE = "mu_sync";
const LIST_COLLECTIONS = ["clips"];
const META_DOCS = [["cats", "categories"]];
const PAGE = 1000;
const CHUNK_ROWS = 200; // clip rows are tiny (a URL + metadata, no bodies)
const CHUNK_BYTES = 800 * 1024;

// FNV-1a over the serialized value — cheap, stable, good enough to answer
// "did this change since the last sync".
function fingerprint(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36) + ":" + str.length;
}

const metaKey = (userId) => `mu_sync_meta_${userId}`;

export function createSyncEngine(supabase, userId, storage) {
  let meta = null;
  let busy = false;

  async function loadMeta() {
    if (meta) return meta;
    const stored = await storage.load(metaKey(userId));
    meta = stored && stored.fp ? stored : { fp: {}, lastPulledAt: null };
    return meta;
  }

  async function saveMeta() {
    await storage.save(metaKey(userId), meta);
  }

  function localRows(state) {
    const rows = [];
    for (const col of LIST_COLLECTIONS) {
      for (const item of state[col] || []) {
        if (item && item.id != null) rows.push({ collection: col, id: String(item.id), json: JSON.stringify(item) });
      }
    }
    for (const [key, docId] of META_DOCS) {
      if (state[key] != null) rows.push({ collection: "meta", id: docId, json: JSON.stringify(state[key]) });
    }
    return rows;
  }

  function diff(state) {
    const upserts = [];
    const seen = {};
    for (const { collection, id, json } of localRows(state)) {
      (seen[collection] = seen[collection] || new Set()).add(id);
      const known = (meta.fp[collection] || {})[id];
      if (known !== fingerprint(json)) upserts.push({ collection, id, json });
    }
    const deletes = [];
    for (const col of LIST_COLLECTIONS) {
      for (const id of Object.keys(meta.fp[col] || {})) {
        if (!(seen[col] && seen[col].has(id))) deletes.push({ collection: col, id });
      }
    }
    return { upserts, deletes };
  }

  async function pullRows() {
    const rows = [];
    for (let from = 0; ; from += PAGE) {
      let q = supabase
        .from(TABLE)
        .select("collection,id,data,deleted,updated_at")
        .eq("user_id", userId)
        .order("updated_at", { ascending: true })
        .order("id", { ascending: true })
        .range(from, from + PAGE - 1);
      if (meta.lastPulledAt) q = q.gt("updated_at", meta.lastPulledAt);
      const { data, error } = await q;
      if (error) throw new Error(`pull failed: ${error.message}`);
      rows.push(...data);
      if (data.length < PAGE) break;
    }
    return rows;
  }

  // Apply pulled rows to a state snapshot. A locally-dirty entry beats the
  // incoming row — the edit was made here, it pushes in the next step.
  function merge(state, rows) {
    if (!rows.length) return { state, changed: false };
    const dirty = {};
    for (const { collection, id, json } of localRows(state)) {
      const known = (meta.fp[collection] || {})[id];
      if (known !== fingerprint(json)) (dirty[collection] = dirty[collection] || new Set()).add(id);
    }

    const next = { ...state };
    const byId = {};
    for (const col of LIST_COLLECTIONS) {
      byId[col] = new Map((next[col] || []).map((it) => [String(it.id), it]));
    }
    let changed = false;

    for (const row of rows) {
      const { collection, id, data, deleted } = row;
      const isDirty = dirty[collection] && dirty[collection].has(id);
      if (collection === "meta") {
        const doc = META_DOCS.find(([, docId]) => docId === id);
        if (!doc) continue;
        if (deleted || isDirty) continue;
        const json = JSON.stringify(data);
        if (JSON.stringify(next[doc[0]]) !== json) {
          next[doc[0]] = data;
          changed = true;
        }
        (meta.fp.meta = meta.fp.meta || {})[id] = fingerprint(json);
        continue;
      }
      if (!LIST_COLLECTIONS.includes(collection)) continue;
      if (isDirty) continue; // local edit wins, push follows
      if (deleted) {
        if (byId[collection].delete(id)) changed = true;
        if (meta.fp[collection]) delete meta.fp[collection][id];
      } else {
        const json = JSON.stringify(data);
        const existing = byId[collection].get(id);
        if (!existing || JSON.stringify(existing) !== json) {
          byId[collection].set(id, data);
          changed = true;
        }
        (meta.fp[collection] = meta.fp[collection] || {})[id] = fingerprint(json);
      }
    }

    if (changed) {
      for (const col of LIST_COLLECTIONS) {
        // Newest-first, matching how the app inserts saves.
        next[col] = [...byId[col].values()].sort(
          (a, b) => new Date(b.savedAt || 0) - new Date(a.savedAt || 0)
        );
      }
    }
    meta.lastPulledAt = rows[rows.length - 1].updated_at;
    return { state: next, changed };
  }

  async function pushDiff({ upserts, deletes }) {
    let batch = [];
    let bytes = 0;
    const flush = async () => {
      if (!batch.length) return;
      const rows = batch.map(({ collection, id, json, deleted }) => ({
        user_id: userId,
        collection,
        id,
        data: deleted ? null : JSON.parse(json),
        deleted: !!deleted,
      }));
      const { error } = await supabase.from(TABLE).upsert(rows);
      if (error) throw new Error(`push failed: ${error.message}`);
      for (const { collection, id, json, deleted } of batch) {
        if (deleted) {
          if (meta.fp[collection]) delete meta.fp[collection][id];
        } else {
          (meta.fp[collection] = meta.fp[collection] || {})[id] = fingerprint(json);
        }
      }
      batch = [];
      bytes = 0;
    };

    for (const u of upserts) {
      if (batch.length >= CHUNK_ROWS || (bytes + u.json.length > CHUNK_BYTES && batch.length)) await flush();
      batch.push(u);
      bytes += u.json.length;
    }
    for (const d of deletes) {
      if (batch.length >= CHUNK_ROWS) await flush();
      batch.push({ ...d, json: "null", deleted: true });
    }
    await flush();
    return upserts.length + deletes.length;
  }

  return {
    get busy() {
      return busy;
    },

    // Pull + merge + push. Returns {state, changed, pulled, pushed}; `state`
    // is the post-merge snapshot to load into the app when `changed`.
    async fullSync(state) {
      if (busy) return null;
      busy = true;
      try {
        await loadMeta();
        const rows = await pullRows();
        const merged = merge(state, rows);
        const pushed = await pushDiff(diff(merged.state));
        await saveMeta();
        return { state: merged.state, changed: merged.changed, pulled: rows.length, pushed };
      } finally {
        busy = false;
      }
    },

    // Push local edits only — the debounced after-save path. Never touches
    // local state.
    async pushChanges(state) {
      if (busy) return null;
      busy = true;
      try {
        await loadMeta();
        const pushed = await pushDiff(diff(state));
        if (pushed) await saveMeta();
        return { pushed };
      } finally {
        busy = false;
      }
    },
  };
}
