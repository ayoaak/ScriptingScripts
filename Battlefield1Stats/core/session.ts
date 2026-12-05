import { Client, SOURCES } from "./client";
import { Bundle, Game, identityKey, lookupKey, normalizeQuery, number, Online, profile, Query, QueryError, reconcile, record, Source, text } from "./domain";
export const STORAGE_KEY = "battlefield.intel.v2";
export const LEGACY_KEY = "bf1.players.v1";
export const FRESH_MS = 5 * 60_000;
export interface SavedPlayer { key: string; query: Query; name: string; personaId?: string; rank?: number; viewedAt: number }
export interface Database { version: 2; players: Record<string, SavedPlayer>; aliases: Record<string, string>; favorites: string[]; recent: string[]; caches: Record<string, Bundle>; last?: string }
export interface Persistence { get(): unknown; set(value: Database): boolean; legacy?(): unknown }
export const emptyDatabase = (): Database => ({ version: 2, players: {}, aliases: {}, favorites: [], recent: [], caches: {} });
const validQuery = (q: unknown): q is Query => record(q) && (q.game === "bf1" || q.game === "bfv") && q.platform === "pc" && !!text(q.name);
const validStats = (x: unknown) => record(x) && Object.values(x).every(n => number(n) !== undefined);
const optionalString = (x: unknown) => x === undefined || typeof x === "string";
const validEquipment = (e: unknown) => record(e) && !!text(e.id) && !!text(e.name) && ["weapon", "vehicle", "gadget"].includes(String(e.kind)) && validStats(e.stats) && optionalString(e.category);
function validBundle(value: unknown, key: string): value is Bundle {
  if (!record(value) || !validQuery(value.query) || number(value.fetchedAt) === undefined || !record(value.sources) || !Array.isArray(value.issues) || !["gametools", "2788"].includes(String(value.profileSource))) return false;
  for (const [source, snap] of Object.entries(value.sources)) {
    if (!["gametools", "2788"].includes(source) || !record(snap) || snap.source !== source || !record(snap.identity) || !text(snap.identity.name) || !record(snap.stats) || number(snap.fetchedAt) === undefined) return false;
    if (!validStats(snap.stats) || !optionalString(snap.identity.personaId) || !optionalString(snap.identity.userId)) return false;
    for (const field of ["weapons", "vehicles", "reports", "progress", "classes", "formerNames"]) if (!Array.isArray(snap[field])) return false;
    if (![...snap.weapons as unknown[], ...snap.vehicles as unknown[]].every(validEquipment)) return false;
    for (const r of snap.reports as unknown[]) if (!record(r) || !text(r.id) || !text(r.map) || !text(r.mode) || !validStats(r.stats) || !optionalString(r.server) || r.time !== undefined && number(r.time) === undefined || !Array.isArray(r.equipment) || !r.equipment.every(validEquipment)) return false;
    if ((snap.progress as unknown[]).some(p => !record(p) || !text(p.name) || p.current !== undefined && number(p.current) === undefined || p.total !== undefined && number(p.total) === undefined)) return false;
    if ((snap.classes as unknown[]).some(c => !record(c) || !text(c.name) || [c.kills, c.seconds, c.score].some(n => n !== undefined && number(n) === undefined))) return false;
    if ((snap.formerNames as unknown[]).some(n => typeof n !== "string")) return false;
    if (!optionalString(snap.bestClass)) return false;
    if (snap.modes !== undefined && (!Array.isArray(snap.modes) || snap.modes.some(m => !record(m) || !text(m.name) || [m.wins, m.losses, m.score].some(n => n !== undefined && number(n) === undefined)))) return false;
    if (snap.platoons !== undefined && (!Array.isArray(snap.platoons) || snap.platoons.some(p => !record(p) || !text(p.name) || !optionalString(p.tag)))) return false;
    if (snap.formerNameHistory !== undefined && (!Array.isArray(snap.formerNameHistory) || snap.formerNameHistory.some(n => !record(n) || !text(n.name) || n.time !== undefined && number(n.time) === undefined))) return false;
  }
  const bundle = value as unknown as Bundle;
  const primary = bundle.sources[bundle.profileSource];
  if (bundle.issues.some(issue => !record(issue) || !["gametools", "2788"].includes(String(issue.source)) || !text(issue.message))) return false;
  const gt = bundle.sources.gametools, other = bundle.sources["2788"];
  if (gt && other && (!gt.identity.personaId || gt.identity.personaId !== other.identity.personaId || gt.identity.userId && other.identity.userId && gt.identity.userId !== other.identity.userId)) return false;
  return !!primary && identityKey(bundle.query, primary.identity) === key;
}
export function restore(raw: unknown): Database {
  const db = emptyDatabase();
  if (!record(raw) || raw.version !== 2 || !record(raw.players)) return db;
  for (const [key, entry] of Object.entries(raw.players)) {
    if (!record(entry) || !validQuery(entry.query) || !text(entry.name) || entry.key !== key) continue;
    const personaId = typeof entry.personaId === "string" && /^\d+$/.test(entry.personaId) ? entry.personaId : undefined;
    if (identityKey(entry.query, { name: entry.name as string, personaId }) !== key) continue;
    db.players[key] = { key, query: entry.query, name: entry.name as string, personaId, rank: number(entry.rank), viewedAt: number(entry.viewedAt) ?? 0 };
    db.aliases[lookupKey(entry.query)] = key;
  }
  if (record(raw.aliases)) for (const [alias, key] of Object.entries(raw.aliases)) if (typeof key === "string" && db.players[key] && alias.startsWith(`${db.players[key]!.query.game}:pc:name:`)) db.aliases[alias] = key;
  const ids = (x: unknown, max: number): string[] => Array.isArray(x) ? [...new Set(x.filter((id): id is string => typeof id === "string" && !!db.players[id]))].slice(0, max) : [];
  db.favorites = ids(raw.favorites, 50); db.recent = ids(raw.recent, 20);
  if (typeof raw.last === "string" && db.players[raw.last]) db.last = raw.last;
  if (record(raw.caches)) for (const [key, value] of Object.entries(raw.caches)) if (db.players[key] && validBundle(value, key)) db.caches[key] = value;
  prune(db); return db;
}
export function migrateLegacy(raw: unknown): Database {
  const db = emptyDatabase();
  if (!record(raw) || raw.version !== 1 || !record(raw.players)) return db;
  const converted: Record<string, string> = {};
  for (const [oldKey, entry] of Object.entries(raw.players)) {
    if (!record(entry) || !text(entry.name)) continue;
    const name = text(entry.name)!, q: Query = { name: text(entry.lookupName) ?? name, game: "bf1", platform: "pc" };
    const personaId = typeof entry.personaId === "string" && /^\d+$/.test(entry.personaId) ? entry.personaId : undefined;
    const key = identityKey(q, { name, personaId }); converted[oldKey] = key;
    db.players[key] = { key, name, query: q, personaId, viewedAt: number(entry.viewedAt) ?? 0 };
    db.aliases[lookupKey(q)] = key;
  }
  const ids = (values: unknown, max: number): string[] => Array.isArray(values) ? [...new Set(values.flatMap(id => typeof id === "string" && converted[id] ? [converted[id]!] : []))].slice(0, max) : [];
  db.favorites = ids(raw.favorites, 50); db.recent = ids(raw.recent, 20);
  if (typeof raw.lastSelected === "string") db.last = converted[raw.lastSelected];
  return db; // Old, differently shaped raw caches are not relabelled as new dual-source data.
}
function prune(db: Database) {
  const cached = Object.keys(db.caches).sort((a, b) => (db.players[b]?.viewedAt ?? 0) - (db.players[a]?.viewedAt ?? 0));
  for (const key of cached.slice(50)) delete db.caches[key];
  const keep = new Set([...db.favorites, ...db.recent, ...Object.keys(db.caches), ...(db.last ? [db.last] : [])]);
  for (const key of Object.keys(db.players)) if (!keep.has(key)) delete db.players[key];
  for (const [alias, key] of Object.entries(db.aliases)) if (!db.players[key]) delete db.aliases[alias];
}
interface Task { query: Query; key: string; sources: Source[]; promise: Promise<void>; finish(): void }
export class Session {
  db: Database; selected?: Query; inputError?: string; storageError?: string;
  private errors = new Map<string, string>(); private running?: Task; private pending?: Task;
  private listeners = new Set<() => void>(); private disposed = false;
  private onlineData: Partial<Record<Game, Online>> = {}; private onlineErrors: Partial<Record<Game, string>> = {}; private onlineTasks: Partial<Record<Game, Promise<void>>> = {};
  constructor(private client: Client, private persistence: Persistence, private now = Date.now) {
    try { const raw = persistence.get(); this.db = raw == null ? migrateLegacy(persistence.legacy?.()) : restore(raw); }
    catch { this.db = emptyDatabase(); this.storageError = "无法读取本地数据，本次仍可查询"; }
  }
  subscribe(listener: () => void) { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; }
  private emit() { if (!this.disposed) for (const listener of this.listeners) listener(); }
  get view() {
    const lookup = this.selected ? lookupKey(this.selected) : undefined;
    const key = lookup ? this.db.aliases[lookup] ?? lookup : undefined;
    return { selected: this.selected, data: key ? this.db.caches[key] : undefined, player: key ? this.db.players[key] : undefined, loading: !!lookup && (this.running?.key === lookup || this.pending?.key === lookup), error: this.inputError ?? (lookup ? this.errors.get(lookup) : undefined), storageError: this.storageError };
  }
  forQuery(query: Query) {
    try { query = normalizeQuery(query); } catch (error) { return { data: undefined, player: undefined, loading: false, error: error instanceof Error ? error.message : "请检查玩家 ID" }; }
    const lookup = lookupKey(query), key = this.db.aliases[lookup] ?? lookup;
    return { data: this.db.caches[key], player: this.db.players[key], loading: this.running?.key === lookup || this.pending?.key === lookup, error: this.errors.get(lookup) };
  }
  online(game: Game) { return { data: this.onlineData[game], error: this.onlineErrors[game], loading: !!this.onlineTasks[game] }; }
  refreshOnline(game: Game, force = false): Promise<void> {
    if (this.disposed) return Promise.resolve();
    if (this.onlineTasks[game]) return this.onlineTasks[game]!;
    const old = this.onlineData[game];
    if (!force && old && this.now() >= old.fetchedAt && this.now() - old.fetchedAt < 600_000) return Promise.resolve();
    const request = this.client.online(game).then(value => { if (!this.disposed) { this.onlineData[game] = value; delete this.onlineErrors[game]; } }).catch(error => { if (!this.disposed) this.onlineErrors[game] = error instanceof Error ? error.message : "在线数据暂不可用"; }).finally(() => { delete this.onlineTasks[game]; this.emit(); });
    this.onlineTasks[game] = request; this.emit(); return request;
  }
  query(query: Query, force = false): Promise<void> { return this.enqueue(query, force, [...SOURCES]); }
  retrySource(query: Query, source: Source): Promise<void> { return this.enqueue(query, true, [source]); }
  retryIssues(query: Query): Promise<void> {
    const issues = this.forQuery(query).data?.issues ?? [];
    return this.enqueue(query, true, issues.length ? [...new Set(issues.map(i => i.source))] : [...SOURCES]);
  }
  private enqueue(query: Query, force: boolean, sources: Source[]): Promise<void> {
    if (this.disposed) return Promise.resolve();
    let q: Query;
    try { q = normalizeQuery(query); } catch (error) { this.inputError = error instanceof Error ? error.message : "请检查玩家 ID"; this.emit(); return Promise.resolve(); }
    const key = lookupKey(q);
    this.inputError = undefined; this.selected = q; this.errors.delete(key);
    if (this.pending && this.pending.key !== key) { this.pending.finish(); this.pending = undefined; }
    if (this.running?.key === key) {
      const missing = sources.filter(source => !this.running!.sources.includes(source));
      if (!missing.length) { this.emit(); return this.running.promise; }
      sources = missing;
    }
    const cacheKey = this.db.aliases[key], cached = cacheKey ? this.db.caches[cacheKey] : undefined;
    if (!force && cached && this.now() >= cached.fetchedAt && this.now() - cached.fetchedAt < FRESH_MS) { this.remember(cacheKey!); this.save(); this.emit(); return Promise.resolve(); }
    if (this.pending?.key === key) { this.pending.sources = [...new Set([...this.pending.sources, ...sources])]; this.emit(); return this.pending.promise; }
    let finish!: () => void; const promise = new Promise<void>(resolve => { finish = resolve; });
    const task = { query: q, key, sources, promise, finish };
    if (this.running) this.pending = task; else { this.running = task; void this.run(task); }
    this.emit(); return promise;
  }
  refresh() { return this.selected ? this.query(this.selected, true) : Promise.resolve(); }
  private remember(key: string) { this.db.last = key; this.db.recent = [key, ...this.db.recent.filter(k => k !== key)].slice(0, 20); if (this.db.players[key]) this.db.players[key]!.viewedAt = this.now(); }
  private async run(task: Task) {
    try {
      const incoming = await this.client.player(task.query, { sources: task.sources });
      if (this.disposed) return;
      const previous = this.forQuery(task.query).data;
      const bundle = reconcile(task.query, previous, incoming, task.sources, this.now());
      this.errors.delete(task.key);
      const primary = profile(bundle), key = identityKey(task.query, primary.identity), oldKey = this.db.aliases[task.key];
      if (oldKey && oldKey !== key && !this.db.players[oldKey]?.personaId) {
        this.db.favorites = [...new Set(this.db.favorites.map(k => k === oldKey ? key : k))]; this.db.recent = [...new Set(this.db.recent.map(k => k === oldKey ? key : k))];
        delete this.db.players[oldKey]; delete this.db.caches[oldKey];
        for (const alias of Object.keys(this.db.aliases)) if (this.db.aliases[alias] === oldKey) this.db.aliases[alias] = key;
      }
      const query = { ...task.query, name: primary.identity.name };
      this.db.players[key] = { key, query, name: primary.identity.name, personaId: primary.identity.personaId, rank: primary.stats.rank, viewedAt: this.now() };
      this.db.aliases[task.key] = key; this.db.aliases[lookupKey(query)] = key; this.db.caches[key] = bundle;
      if (this.selected && lookupKey(this.selected) === task.key) this.remember(key);
      this.save();
    } catch (error) {
      if (!this.disposed) {
        this.errors.set(task.key, error instanceof Error ? error.message : "暂时无法连接");
        const key = this.db.aliases[task.key], previous = key ? this.db.caches[key] : undefined;
        if (previous && error instanceof QueryError && error.issues.length) {
          this.db.caches[key!] = { ...previous, issues: [...previous.issues.filter(i => !task.sources.includes(i.source)), ...error.issues] };
          this.save();
        }
      }
    }
    finally {
      this.running = undefined; task.finish(); const next = this.pending; this.pending = undefined;
      if (next && !this.disposed) { this.running = next; void this.run(next); }
      this.emit();
    }
  }
  favorite(key: string): string | undefined {
    if (!this.db.players[key]) return "请先查询玩家";
    if (this.db.favorites.includes(key)) this.db.favorites = this.db.favorites.filter(k => k !== key);
    else { if (this.db.favorites.length >= 50) return "最多收藏 50 位玩家"; this.db.favorites.unshift(key); }
    this.save(); this.emit(); return this.storageError;
  }
  removeRecent(key: string) { this.db.recent = this.db.recent.filter(k => k !== key); this.save(); this.emit(); }
  save() { prune(this.db); try { this.storageError = this.persistence.set(JSON.parse(JSON.stringify(this.db))) ? undefined : "本次更改尚未保存，请重试保存"; } catch { this.storageError = "本次更改尚未保存，请重试保存"; } }
  retrySave() { this.save(); this.emit(); }
  dispose() { this.disposed = true; this.pending?.finish(); this.pending = undefined; this.listeners.clear(); }
}
