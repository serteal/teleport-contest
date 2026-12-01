// test/ext/strict-views.mjs - a test-only guard: every struct view (rt/struct.js) throws on
// reading or writing a property that is not a field of its struct.  A C macro alias written as
// a field (`lv.doormask` for `lv.flags`, `t.teledest` for `t.launch`) otherwise reads
// `undefined` and writes a JS property the engine never sees.  So do a view converted to a
// string and a number read as an object (a char array member is an address: `u.uachieved[i]`).
//
// Import it before anything that loads rt/struct.js (first import of a test file, or
// `node --import ./test/ext/strict-views.mjs`).  It costs the game nothing: a struct's fields
// are accessors on its view class's prototype and are found before the guard, which sits at
// the end of the prototype chain and is reached only by a name the struct does not have.
// The view classes are caught as rt/struct.js registers them (its `records` map); nothing in
// js/ is changed.

const OWN = new Set(["_a", "_m"]); // the view's own properties (rt/struct.js View constructor)
// names asked of any object by the language and the tools (await, inspection, JSON), and the
// runtime's own duck-typing probes of an argument: `get` (rt/locals.js fill(): a typed array?),
// `rest` (host/boot.js cArg(): a va_list?)
const ASKED = new Set(["then", "toJSON", "inspect", "asymmetricMatch", "$$typeof", "nodeType", "get", "rest"]);

export const misses = []; // with STRICT_VIEWS=log: { struct, op, name, at } instead of throwing

// misses found in code this guard does not answer for, reported (stderr, once) instead of thrown:
// "<struct>.<name>" -> where
export const KNOWN = {};
const told = new Set();

function miss(struct, op, name, why = `struct ${struct}: ${op} of '${name}', which is not one of its fields`) {
  const err = new TypeError(why);
  const known = KNOWN[`${struct}.${name}`];
  if (known && process.env.STRICT_VIEWS !== "log") {
    if (!told.has(known)) process.stderr.write(`strict-views: known: ${struct}.${name} in ${known}\n`);
    told.add(known);
    return undefined;
  }
  if (process.env.STRICT_VIEWS !== "log") throw err;
  const at = err.stack.split("\n").slice(2).find((l) => !l.includes("strict-views")) ?? "";
  misses.push({ struct, op, name, at: at.trim() });
  return undefined;
}

function guard(View) {
  const struct = View.name;
  const end = new Proxy(Object.prototype, {
    get(target, name, receiver) {
      if (typeof name === "symbol" || name in target || ASKED.has(name)) return Reflect.get(target, name, receiver);
      return miss(struct, "read", name);
    },
    set(target, name, value, receiver) {
      if (typeof name === "symbol" || OWN.has(name)) return Reflect.set(target, name, value, receiver);
      miss(struct, "write", name);
      return Reflect.set(target, name, value, receiver);
    },
  });
  Object.setPrototypeOf(View.prototype, end);
  // a view converted to a string is "[object Object]", not its address: as a property key
  // (`chars[view]`) it reads `undefined`
  Object.defineProperty(View.prototype, "toString", {
    value() { miss(struct, "read", "toString", `struct ${struct}: a view converted to a string (not its address)`); return Object.prototype.toString.call(this); },
  });
}

// rt/struct.js keeps its view classes in a Map (name -> class with kind "record"): the first
// such entry names that map, whose own `set` then guards every class put in it
const mapSet = Map.prototype.set;
Map.prototype.set = function (key, value) {
  if (typeof value === "function" && value.kind === "record" && typeof key === "string") {
    Map.prototype.set = mapSet;
    const records = this;
    records.set = function (k, v) {
      if (typeof v === "function" && v.kind === "record") guard(v);
      return mapSet.call(records, k, v);
    };
    guard(value);
  }
  return mapSet.call(this, key, value);
};

// A char array member (`u.uachieved`, `otmp.oname`) and a `char *` or `void *` member read as a
// plain address, a number: `u.uachieved[i]`, its `.length` or a field of it reads `undefined`.
// A number is refused every name it does not have (Number.prototype's and Object.prototype's)
// the same way, by a guard at the end of Number.prototype's chain.
Object.setPrototypeOf(Number.prototype, new Proxy(Object.prototype, {
  get(target, name, receiver) {
    if (typeof name === "symbol" || name in target || ASKED.has(name)) return Reflect.get(target, name, receiver);
    return miss("number", "read", name, `a number has no '${name}' (a char array or char * member is an address)`);
  },
}));

if (process.env.STRICT_VIEWS === "log") {
  process.on("exit", () => {
    const seen = new Map();
    for (const m of misses) {
      const k = `${m.struct} ${m.op} ${m.name} ${m.at}`;
      seen.set(k, (seen.get(k) ?? 0) + 1);
    }
    for (const [k, n] of seen) process.stderr.write(`strict-views: ${k} (x${n})\n`);
  });
}
