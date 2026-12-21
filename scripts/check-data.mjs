// Checks that everything the data refers to exists: citations, sources,
// questions, species, sites and fossils. It also flags sources nothing uses,
// dates that run backwards, and finds listed twice.
//
// Run with: npm run check:data
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";

// The data files use the bundler's paths ("@/x", "./x"); teach Node the same.
const src = new URL("../src/", import.meta.url);
registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith("@/")) spec = new URL(spec.slice(2), src).href;
    if (/^(\.|file:)/.test(spec) && !/\.\w+$/.test(spec)) spec += ".ts";
    return next(spec, spec.endsWith(".json") ? { ...ctx, importAttributes: { type: "json" } } : ctx);
  },
});

const load = (name) => import(new URL(`data/${name}.ts`, src).href);
const { sources } = await load("sources");
const { claims } = await load("claims");
const { taxa } = await load("taxa");
const { sites, fossils } = await load("fossils");
const { migrations } = await load("migrations");
const { culture, TOOL_NOTES } = await load("culture");
const { methods } = await load("methods");
const { theories } = await load("theories");
const { FINDS } = await load("ranges");

const ids = (list) => new Set(list.map((x) => x.id));
const known = { source: ids(sources), claim: ids(claims), taxon: ids(taxa), site: ids(sites), fossil: ids(fossils) };
const problems = [];
const used = new Set();
const need = (kind, id, where) => {
  if (kind === "source") used.add(id);
  if (id && !known[kind].has(id)) problems.push(`${where}: no ${kind} "${id}"`);
};

for (const [name, list] of Object.entries({ sources, claims, taxa, sites, fossils, migrations, culture, methods, theories }))
  if (ids(list).size !== list.length) problems.push(`${name}: duplicate ids`);

for (const [name, list] of Object.entries({ claims, taxa, fossils, migrations, culture, methods, theories, notes: Object.values(TOOL_NOTES) }))
  for (const x of list) {
    const where = `${name}/${x.id ?? ""}`;
    const cited = [...JSON.stringify(x).matchAll(/\[@([\w,-]+)\]/g)].flatMap((m) => m[1].split(","));
    cited.forEach((id) => need("source", id, where));
    x.sourceIds?.forEach((id) => need("source", id, where));
    if (x.sourceIds) for (const id of cited) if (!x.sourceIds.includes(id)) problems.push(`${where}: cites ${id} but does not list it`);
    x.claimIds?.forEach((id) => need("claim", id, where));
    x.relatedClaimIds?.forEach((id) => need("claim", id, where));
    need("claim", x.claimId, where);
    x.taxonIds?.forEach((id) => need("taxon", id, where));
    x.makers?.forEach((m) => need("taxon", m.id, where));
    need("taxon", x.taxonId, where);
    x.sites?.forEach((id) => need("site", id, where));
    x.fossilIds?.forEach((id) => need("fossil", id, where));
  }
for (const s of sites) s.taxonIds.forEach((id) => need("taxon", id, `sites/${s.id}`));
for (const f of FINDS) need("taxon", f.taxonId, `finds/${f.name}`);

for (const s of sites) if (s.ka[0] < s.ka[1]) problems.push(`sites/${s.id}: dates run backwards`);
for (const f of FINDS) if (f.from < f.to) problems.push(`finds/${f.name}: dates run backwards`);
for (const t of taxa) if (t.rangeStartKa < t.rangeEndKa) problems.push(`taxa/${t.id}: dates run backwards`);
for (const f of FINDS)
  for (const s of sites)
    if (s.taxonIds.includes(f.taxonId) && s.name.split(/[ ,(]/)[0] === f.name.split(/[ ,(]/)[0] && Math.hypot(s.lat - f.lat, s.lon - f.lon) < 1)
      problems.push(`finds/${f.name}: already on the map as sites/${s.id}`);

// Components and pages cite sources too.
const { globSync } = await import("node:fs");
for (const file of globSync("**/*.{ts,tsx}", { cwd: src })) {
  if (file.endsWith("data/sources.ts")) continue;
  const text = readFileSync(new URL(file, src), "utf8");
  // Comments explain the citation syntax with a made-up source.
  for (const m of text.replaceAll("[@smith-2020]", "").matchAll(/\[@([\w,-]+)\]/g)) m[1].split(",").forEach((id) => need("source", id, file));
  for (const s of sources) if (text.includes(`"${s.id}"`)) used.add(s.id);
}
const idle = sources.filter((s) => !used.has(s.id)).map((s) => s.id);

if (idle.length) console.log(`Sources nothing cites: ${idle.join(", ")}`);
if (problems.length) {
  console.log([...new Set(problems)].join("\n"));
  process.exit(1);
}
console.log(`${sources.length} sources, ${claims.length} questions, ${taxa.length} species, ${sites.length + FINDS.length} places: all references resolve.`);
