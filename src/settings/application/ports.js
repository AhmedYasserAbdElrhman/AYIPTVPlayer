/**
 * @typedef {'account'|'appearance'} Scope
 * @typedef {{ownerId:string, styleId:string, generation:number}} Session
 * @typedef {Session & {kind:Scope}} Address
 * @typedef {Record<string,boolean|number|string>} Values
 * @typedef {{ok:false, error:string}} Failure
 * @typedef {{ok:true, revision:number, values:Values, legacyMigrated:boolean}} RecordResult
 * @typedef {() => boolean} Current Recheck durable access and generation immediately before mutation.
 * @typedef {Object} Repository
 * @property {(address:Address, current:Current) => RecordResult|Failure|Promise<RecordResult|Failure>} read
 * @property {(address:Address, expectedRevision:number, values:Values, current:Current) => RecordResult|Failure|Promise<RecordResult|Failure>} write
 *
 * Each write replaces one scope atomically, stamping legacy completion and incrementing
 * the revision. A missing record is revision zero. Return safe codes without raw errors.
 * @typedef {import('../domain/definitions.js').Definition} Definition
 * @typedef {(definition:Definition, value:boolean|number|string) => boolean} Supports
 * @typedef {(values:Values) => boolean|void} Apply Synchronous, idempotent. False means failure.
 */

export function validSession(session) {
    const opaque = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(value);
    return opaque(session?.ownerId) && opaque(session.styleId) &&
        Number.isSafeInteger(session.generation) && session.generation >= 0;
}

/**
 * @typedef {Object} Options
 * @property {Session} session
 * @property {(session:Session) => boolean} isCurrent
 * @property {Repository} repository
 * @property {ReturnType<typeof import('../domain/definitions.js').createCatalog>} [catalog]
 * @property {Supports} [supports]
 * @property {Apply} [apply]
 */

/**
 * @typedef {{scope:Scope, expectedRevision:number}} Target
 * @typedef {Target & {values:Values}} Change
 * @typedef {{scope:Scope, revision:number, changedKeys:string[]}} Committed
 * @typedef {'applied'|'failed'|'rollback-failed'} EffectStatus
 * @typedef {Failure|{ok:true}} Outcome
 * @typedef {Failure|(Committed & {ok:true, effectStatus:EffectStatus})} WriteResult
 * @typedef {{ready:boolean, revisions:Object, saved:Values, temporary:Values, effective:Values,
 *   errors:Object, pending?:string[], effectStatus?:EffectStatus}} Snapshot
 * @typedef {{ok:boolean, errors:Object, effectStatus:EffectStatus}} Loaded
 *
 * @typedef {Object} Settings
 * @property {(options?:{legacyUI?:{theme?:string,language?:string,highContrast?:boolean}}) => Promise<Loaded|Failure>} initialize
 * @property {() => {id:string,items:Definition[]}[]} listSections Available options in display order.
 * @property {(itemOverrides?:Values) => Snapshot} getSnapshot Overrides affect this read only.
 * @property {(request:Change) => Outcome} preview One temporary patch. Delayed preferences cannot preview.
 * @property {() => Outcome} cancelPreview
 * @property {(request:Change) => Promise<WriteResult>} commit One scope per transaction.
 * @property {(request:Target & {id:string}) => Promise<WriteResult>} resetPreference
 * @property {(request:Target & {section:string}) => Promise<WriteResult>} resetSection
 * @property {(request:Target) => Promise<WriteResult>} resetPreferences
 * @property {(id:string, value:boolean|number|string) => Outcome} setDefault Refresh a verified immediate default without saving a preference.
 * @property {() => Outcome} retryEffects Retry immediate effects without writing.
 * @property {(id?: string) => Outcome} activatePending Apply one deferred definition by ID, or account-owned values at the next media load.
 * @property {(listener:(event:Committed) => void) => () => void} subscribe Returns a disposer.
 * @property {() => void} dispose Cancel the preview before retiring this generation.
 */
