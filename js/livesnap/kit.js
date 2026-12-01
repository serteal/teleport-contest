// livesnap/kit.js - the kit's machine-readable specification (phase2/state): the ruleset
// registry (enumeration keys by C index) and the JSON Schema (field types, enumerations, the
// defaults a canonical record elides).  The adapter (phase2-adapter.mjs) hands them over before
// Livesnap is first used; codec.js, tables.js and index.js read KIT when they use them (this file
// imports nothing, so the adapter can load it before the engine).

export const KIT = { registry: null, schema: null };

/** registry: phase2/state/nethack-5.0.0.json; schema: phase2/state/livesnap.schema.json. */
export function useKit(registry, schema) {
  KIT.registry = registry;
  KIT.schema = schema;
}
