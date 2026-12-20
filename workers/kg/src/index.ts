/**
 * PrimeKG on the edge.
 *
 * Harvard's precision-medicine knowledge graph — 129,375 nodes and 8,100,498
 * edges — as a read-only JSON API over Cloudflare D1. The data is CC0
 * (doi:10.7910/DVN/IXA7BM); this only serves it.
 *
 * PrimeKG stores every edge in both directions, so a traversal only ever
 * follows `x` and the one index on (x, rel, y) answers everything. Walking by
 * levels, keeping a visited set, is what keeps multi-hop queries fast: six
 * hops out of a rare disease reach ~46,000 nodes in about half a second.
 *
 *   GET /meta                        the kinds, the relations, the totals
 *   GET /search?q=sarcoma&kind=disease
 *   GET /node/:id                    one node and its neighbours by relation
 *   GET /walk?from=<id>&rel=…&hops=3 the frontier at each hop
 *   GET /path?from=<id>&to=<id>      a shortest path, breadth-first
 */

interface Env {
  KG: D1Database;
}

/**
 * Every read goes through a session in `first-unconstrained` mode, which lets
 * D1 answer from the replica nearest the Worker instead of the primary in
 * Newark. For a read-only graph that is free latency: no write ever has to be
 * read back, so there is no consistency to preserve.
 */
type KG = D1DatabaseSession;

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, OPTIONS',
  'access-control-max-age': '86400',
};

const json = (body: unknown, status = 200, maxAge = 86400) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': `public, max-age=${maxAge}`,
      ...CORS,
    },
  });

const fail = (message: string, status = 400) => json({ error: message }, status, 0);

/**
 * What someone types, as an FTS5 query.
 *
 * FTS5's syntax treats `-`, `*`, `"`, `(`, `:` and the bare words AND, OR, NOT
 * as operators, so a name like "Hodgkin's" or "non-small cell" is a syntax
 * error rather than a search. Every token is therefore stripped to letters and
 * digits and quoted as a phrase, which cannot be an operator; the last token
 * also gets a `*`, because the last word of a search box is usually half-typed.
 */
function fts(term: string): string {
  const tokens = term
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((t) => t.length > 0);
  if (!tokens.length) return '';
  return tokens.map((t, i) => (i === tokens.length - 1 ? `"${t}"*` : `"${t}"`)).join(' ');
}

/** `?rel=ppi,target` -> the ids those names have in the rel table. */
async function relIds(kg: KG, spec: string | null): Promise<number[] | null> {
  if (!spec) return null;
  const names = spec.split(',').map((s) => s.trim()).filter(Boolean);
  if (!names.length) return null;
  const marks = names.map(() => '?').join(',');
  const { results } = await kg.prepare(`SELECT id FROM rel WHERE name IN (${marks})`)
    .bind(...names)
    .all<{ id: number }>();
  return results.map((r) => r.id);
}

/**
 * D1 binds at most 100 parameters per statement, so a frontier of thousands
 * has to go in chunks — but sent with batch(), so the chunks cost one round
 * trip between the Worker and the database instead of one each. Awaiting them
 * in a loop is what turns a 3-hop walk from 300 ms into 8 seconds.
 */
const CHUNK = 80;

function chunks<T>(xs: T[], n = CHUNK): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += n) out.push(xs.slice(i, i + n));
  return out;
}

/** One hop: every node reachable from `ids`, minus the ones already seen.
 *
 * The node table is joined here rather than looked up afterwards: a separate
 * name lookup would double the round trips, and over a transatlantic hop the
 * round trips, not the queries, are the whole cost.
 */
async function step(kg: KG, ids: number[], rels: number[] | null, seen: Set<number>) {
  const out = new Map<number, { from: number; rel: number; name: string; kind: number }>();
  const filter = rels?.length ? ` AND e.rel IN (${rels.map(() => '?').join(',')})` : '';
  const stmts = chunks(ids).map((c) =>
    kg
      .prepare(
        `SELECT e.x, e.rel, e.y, n.name, n.kind
           FROM edge e JOIN node n ON n.id = e.y
          WHERE e.x IN (${c.map(() => '?').join(',')})${filter}`,
      )
      .bind(...c, ...(rels ?? [])),
  );
  if (!stmts.length) return out;
  type Row = { x: number; rel: number; y: number; name: string; kind: number };
  for (const page of await kg.batch<Row>(stmts)) {
    for (const e of page.results) {
      if (!seen.has(e.y) && !out.has(e.y)) {
        out.set(e.y, { from: e.x, rel: e.rel, name: e.name, kind: e.kind });
      }
    }
  }
  return out;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === 'OPTIONS') return new Response(null, { headers: CORS });
    if (request.method !== 'GET') return fail('GET only', 405);

    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';
    const q = url.searchParams;
    const kg = env.KG.withSession('first-unconstrained');

    try {
      if (path === '/' || path === '/meta') {
        const [kinds, rels, totals] = await kg.batch([
          kg.prepare('SELECT id, name FROM kind ORDER BY id'),
          kg.prepare('SELECT id, name FROM rel ORDER BY id'),
          // Read from the stat table, never count. D1 bills by rows read, and
          // `count(*) FROM edge` reads all 8,100,498 of them — one call to this
          // endpoint would spend more than a day's free allowance.
          kg.prepare(
            `SELECT (SELECT v FROM stat WHERE k = 'nodes') AS nodes,
                    (SELECT v FROM stat WHERE k = 'edges') AS edges`,
          ),
        ]);
        return json({
          source: 'PrimeKG (Chandak, Huang & Zitnik 2023), CC0, doi:10.7910/DVN/IXA7BM',
          ...(totals.results[0] as object),
          kinds: kinds.results,
          relations: rels.results,
          endpoints: ['/search?q=', '/node/:id', '/around/:id', '/disease/:id', '/walk?from=&hops=', '/path?from=&to='],
        });
      }

      if (path === '/search') {
        const term = (q.get('q') ?? '').trim();
        if (term.length < 2) return fail('q needs at least two characters');
        const kind = q.get('kind');
        const limit = Math.min(Number(q.get('limit')) || 25, 100);
        const match = fts(term);
        if (!match) return json({ query: term, results: [], kinds: [] });

        // bm25 scores relevance and is negative-better; degree breaks the ties
        // the way a reader would want them broken, since among a dozen nodes
        // whose names match equally, the one the world has studied is the one
        // being looked for. The weight is small enough that a hub never
        // outranks an exact name.
        const order = 'bm25(node_fts) - 0.35 * log(n.deg + 1)';
        const [hits, facets] = await kg.batch([
          kg
            .prepare(
              `SELECT n.id, n.name, k.name AS kind, n.deg
                 FROM node_fts f JOIN node n ON n.id = f.rowid JOIN kind k ON k.id = n.kind
                WHERE node_fts MATCH ? ${kind ? 'AND k.name = ? ' : ''}
                ORDER BY ${order} LIMIT ?`,
            )
            .bind(match, ...(kind ? [kind] : []), limit),
          // What else the word hits, so a search says how big its own answer is
          kg
            .prepare(
              `SELECT k.name AS kind, count(*) AS n
                 FROM node_fts f JOIN node n ON n.id = f.rowid JOIN kind k ON k.id = n.kind
                WHERE node_fts MATCH ? GROUP BY k.name ORDER BY n DESC`,
            )
            .bind(match),
        ]);
        return json({ query: term, results: hits.results, kinds: facets.results });
      }

      // The neighbourhood of any node, as a graph rather than a list: the node,
      // how many links it has of each kind, the neighbours worth drawing, and —
      // the part that makes it a graph — the edges among those neighbours.
      const near = path.match(/^\/around\/(\d+)$/);
      if (near) {
        const id = Number(near[1]);
        const cap = Math.min(Math.max(Number(q.get('cap')) || 110, 10), 400);
        const only = await relIds(kg, q.get('rel'));
        const relFilter = only?.length ? ` AND e.rel IN (${only.join(',')})` : '';

        const [self, groups, picks] = await kg.batch([
          kg.prepare(
            `SELECT n.id, n.name, n.deg, n.ref, n.src, k.name AS kind
               FROM node n JOIN kind k ON k.id = n.kind WHERE n.id = ?`,
          ).bind(id),
          kg.prepare(
            `SELECT r.name AS rel, count(*) AS n
               FROM edge e JOIN rel r ON r.id = e.rel
              WHERE e.x = ? GROUP BY r.name ORDER BY n DESC`,
          ).bind(id),
          // Every relation gets an equal share of the drawing, so a node with
          // one strong relation and six weak ones still shows all seven; within
          // a relation the best-connected come first. The share has to be
          // counted in SQL, not guessed here: a node with a single relation
          // should spend the whole budget on it, and the graph's biggest hub
          // has exactly one.
          kg.prepare(
            `WITH k AS (SELECT count(DISTINCT e.rel) AS n FROM edge e WHERE e.x = ?1${relFilter})
             SELECT id, name, kind, deg, rel FROM (
               SELECT n.id, n.name, k2.name AS kind, n.deg, r.name AS rel,
                      row_number() OVER (PARTITION BY e.rel ORDER BY n.deg DESC) AS rn
                 FROM edge e
                 JOIN node n ON n.id = e.y
                 JOIN kind k2 ON k2.id = n.kind
                 JOIN rel r ON r.id = e.rel
                WHERE e.x = ?1${relFilter}
             ) WHERE rn <= max(6, (SELECT ?2 / n FROM k)) ORDER BY deg DESC LIMIT ?2`,
          ).bind(id, cap),
        ]);
        if (!self.results.length) return fail('no such node', 404);

        const ring = picks.results as { id: number; name: string; kind: string; deg: number; rel: string }[];
        const ids = ring.map((n) => n.id);
        const at = new Map(ids.map((v, i) => [v, i]));

        // Integer ids go into the SQL directly: D1 binds at most 100 parameters
        // and this needs twice that, and a number parsed by Number() cannot
        // carry anything but a number.
        let links: [number, number, string][] = [];
        if (ids.length > 1) {
          const list = ids.join(',');
          const { results } = await kg
            .prepare(
              `SELECT e.x, e.y, r.name AS rel FROM edge e JOIN rel r ON r.id = e.rel
                WHERE e.x IN (${list}) AND e.y IN (${list})`,
            )
            .all<{ x: number; y: number; rel: string }>();
          const seen = new Set<string>();
          for (const e of results) {
            const a = at.get(e.x)!, b = at.get(e.y)!;
            // PrimeKG holds both directions; one line is enough to draw
            const key = a < b ? `${a}:${b}:${e.rel}` : `${b}:${a}:${e.rel}`;
            if (a !== b && !seen.has(key)) { seen.add(key); links.push([a, b, e.rel]); }
          }
        }

        return json({
          node: self.results[0],
          groups: groups.results,
          nodes: ring,
          links,
          shown: ring.length,
        });
      }

      const one = path.match(/^\/node\/(\d+)$/);
      if (one) {
        const id = Number(one[1]);
        const limit = Math.min(Number(q.get('limit')) || 400, 2000);
        const [self, edges] = await kg.batch([
          kg.prepare(
            'SELECT n.id, n.name, k.name AS kind, n.ref, n.src FROM node n JOIN kind k ON k.id = n.kind WHERE n.id = ?',
          ).bind(id),
          kg.prepare(
            `SELECT r.name AS rel, n.id, n.name, k.name AS kind
               FROM edge e JOIN node n ON n.id = e.y
               JOIN rel r ON r.id = e.rel JOIN kind k ON k.id = n.kind
              WHERE e.x = ? LIMIT ?`,
          ).bind(id, limit),
        ]);
        if (!self.results.length) return fail('no such node', 404);
        const by: Record<string, unknown[]> = {};
        for (const e of edges.results as { rel: string }[]) (by[e.rel] ??= []).push(e);
        const degree = await kg.prepare('SELECT count(*) AS n FROM edge WHERE x = ?')
          .bind(id)
          .first<{ n: number }>();
        return json({ node: self.results[0], degree: degree?.n ?? 0, neighbours: by });
      }

      // The walk the Sarkome page tells, for any of PrimeKG's 17,080 diseases:
      // what the graph holds directly, whether any drug targets those genes,
      // the proteins they touch, the drugs on those, and which are oncology.
      const dis = path.match(/^\/disease\/(\d+)$/);
      if (dis) {
        const id = Number(dis[1]);
        const geneCap = Math.min(Number(q.get('genes')) || 250, 1200);
        const partCap = Math.min(Number(q.get('partners')) || 1500, 6000);

        const [self, direct, pheno, parents, own] = await kg.batch([
          // geneCount is counted, not taken from the list: the list is capped so
          // the walk stays cheap, and reporting the cap as the total would lie
          // about every disease the world has studied hard.
          kg.prepare(
            `SELECT n.id, n.name,
                    (SELECT count(*) FROM edge WHERE x = n.id) AS degree,
                    (SELECT count(*) FROM edge e JOIN node g ON g.id = e.y
                      WHERE e.x = n.id
                        AND e.rel = (SELECT id FROM rel WHERE name = 'associated with')
                        AND g.kind = (SELECT id FROM kind WHERE name = 'gene/protein')) AS geneTotal
               FROM node n WHERE n.id = ?`,
          ).bind(id),
          kg.prepare(
            `SELECT n.id, n.name FROM edge e JOIN node n ON n.id = e.y
              WHERE e.x = ? AND e.rel = (SELECT id FROM rel WHERE name = 'associated with')
                AND n.kind = (SELECT id FROM kind WHERE name = 'gene/protein') LIMIT ?`,
          ).bind(id, geneCap),
          kg.prepare(
            `SELECT n.name FROM edge e JOIN node n ON n.id = e.y
              WHERE e.x = ? AND e.rel = (SELECT id FROM rel WHERE name = 'phenotype present') LIMIT 20`,
          ).bind(id),
          kg.prepare(
            `SELECT n.id, n.name FROM edge e JOIN node n ON n.id = e.y
              WHERE e.x = ? AND e.rel = (SELECT id FROM rel WHERE name = 'parent-child')
                AND n.kind = (SELECT id FROM kind WHERE name = 'disease') LIMIT 25`,
          ).bind(id),
          kg.prepare(
            `SELECT n.name FROM edge e JOIN node n ON n.id = e.y
              WHERE e.x = ? AND e.rel = (SELECT id FROM rel WHERE name = 'indication') LIMIT 50`,
          ).bind(id),
        ]);
        if (!self.results.length) return fail('no such node', 404);
        const me = self.results[0] as { id: number; name: string; degree: number; geneTotal: number };
        const genes = direct.results as { id: number; name: string }[];
        const geneIds = genes.map((g) => g.id);

        // Does anything already target those genes? For a rare disease: no.
        const drugsOn = async (ids: number[], cap: number) => {
          const rows: { host: number; id: number; name: string }[] = [];
          if (!ids.length) return rows;
          const stmts = chunks(ids).map((c) =>
            kg
              .prepare(
                `SELECT e.x AS host, n.id, n.name FROM edge e JOIN node n ON n.id = e.y
                  WHERE e.x IN (${c.map(() => '?').join(',')})
                    AND e.rel = (SELECT id FROM rel WHERE name = 'target')
                    AND n.kind = (SELECT id FROM kind WHERE name = 'drug')`,
              )
              .bind(...c),
          );
          for (const page of await kg.batch<{ host: number; id: number; name: string }>(stmts)) {
            rows.push(...page.results);
            if (rows.length > cap) break;
          }
          return rows;
        };

        const directDrugs = await drugsOn(geneIds, 4000);

        // One hop out: the proteins those genes touch.
        const seen = new Set<number>([id, ...geneIds]);
        const partnerMap = await step(kg, geneIds, [
          (await relIds(kg, 'ppi'))![0],
        ], seen);
        const partners = [...partnerMap.keys()].slice(0, partCap);
        const hostGene = new Map(genes.map((g) => [g.id, g.name]));

        const hop2Drugs = await drugsOn(partners, 12000);
        const drugIds = [...new Set(hop2Drugs.map((d) => d.id))];

        // What each of those drugs is approved for decides what is signal.
        const indications = new Map<number, string[]>();
        if (drugIds.length) {
          const stmts = chunks(drugIds).map((c) =>
            kg
              .prepare(
                `SELECT e.x AS drug, n.name FROM edge e JOIN node n ON n.id = e.y
                  WHERE e.x IN (${c.map(() => '?').join(',')})
                    AND e.rel = (SELECT id FROM rel WHERE name = 'indication')`,
              )
              .bind(...c),
          );
          for (const page of await kg.batch<{ drug: number; name: string }>(stmts)) {
            for (const r of page.results) {
              const list = indications.get(r.drug) ?? [];
              if (list.length < 6) list.push(r.name);
              indications.set(r.drug, list);
            }
          }
        }

        const CANCER = /cancer|sarcoma|carcinoma|tumor|neoplasm|lymphoma|leukemia|melanoma|myeloma|glioma|blastoma/i;
        const byProtein = new Map<number, { p: string; via: string[]; drugs: unknown[] }>();
        const hits = new Set<string>();
        for (const d of hop2Drugs) {
          const host = partnerMap.get(d.host);
          if (!host) continue;
          const entry =
            byProtein.get(d.host) ??
            { p: host.name, via: [hostGene.get(host.from) ?? ''], drugs: [] };
          const forList = indications.get(d.id) ?? [];
          entry.drugs.push({ n: d.name, for: forList });
          if (forList.some((f) => CANCER.test(f))) hits.add(d.name);
          byProtein.set(d.host, entry);
        }

        return json({
          id: me.id,
          name: me.name,
          degree: me.degree,
          genes: genes.map((g) => g.name),
          geneCount: me.geneTotal,
          geneShown: genes.length,
          phenotypes: (pheno.results as { name: string }[]).map((p) => p.name),
          parents: (parents.results as { name: string }[]).map((p) => p.name),
          ownDrugs: (own.results as { name: string }[]).map((d) => d.name),
          directDrugs: [...new Set(directDrugs.map((d) => d.name))],
          directDrugCount: new Set(directDrugs.map((d) => d.name)).size,
          partnerCount: partnerMap.size,
          // gene -> the proteins it touches, the shape the page draws ring 2 from
          partners: partners.reduce<Record<string, string[]>>((acc, p) => {
            const v = partnerMap.get(p)!;
            const g = hostGene.get(v.from) ?? '?';
            (acc[g] ??= []).push(v.name);
            return acc;
          }, {}),
          hop2ProteinCount: byProtein.size,
          hop2DrugCount: drugIds.length,
          hop2: [...byProtein.values()],
          oncologyHits: [...hits],
        });
      }

      if (path === '/walk') {
        const from = Number(q.get('from'));
        if (!from) return fail('from must be a node id');
        const hops = Math.min(Math.max(Number(q.get('hops')) || 2, 1), 6);
        const rels = await relIds(kg, q.get('rel'));
        const cap = Math.min(Number(q.get('cap')) || 1200, 8000);

        const seen = new Set<number>([from]);
        let frontier = [from];
        const levels: { hop: number; found: number; nodes: unknown[] }[] = [];
        for (let h = 1; h <= hops && frontier.length; h++) {
          const next = await step(kg, frontier, rels, seen);
          const ids = [...next.keys()].slice(0, cap);
          for (const id of ids) seen.add(id);
          levels.push({
            hop: h,
            found: next.size,
            nodes: ids.map((id) => {
              const n = next.get(id)!;
              return { id, name: n.name, kind: n.kind, from: n.from, rel: n.rel };
            }),
          });
          frontier = ids;
        }
        return json({ from, hops, reached: seen.size - 1, levels });
      }

      if (path === '/path') {
        const from = Number(q.get('from'));
        const to = Number(q.get('to'));
        if (!from || !to) return fail('from and to must be node ids');
        const max = Math.min(Math.max(Number(q.get('max')) || 4, 1), 6);
        const rels = await relIds(kg, q.get('rel'));

        // Breadth-first with a visited set: the frontier stays small enough to
        // bind, and the first time `to` appears the path through it is shortest.
        const parent = new Map<number, { from: number; rel: number; name: string; kind: number }>();
        const seen = new Set<number>([from]);
        let frontier = [from];
        let hit = false;
        for (let h = 1; h <= max && frontier.length && !hit; h++) {
          const next = await step(kg, frontier, rels, seen);
          for (const [id, via] of next) {
            seen.add(id);
            parent.set(id, via);
            if (id === to) hit = true;
          }
          frontier = [...next.keys()];
          if (frontier.length > 40000) break;
        }
        if (!hit) return json({ from, to, found: false, searched: seen.size });

        const chain: { id: number; rel: number | null }[] = [{ id: to, rel: null }];
        let cur = to;
        while (cur !== from) {
          const via = parent.get(cur)!;
          chain[chain.length - 1].rel = via.rel;
          chain.push({ id: via.from, rel: null });
          cur = via.from;
        }
        chain.reverse();
        const named = new Map<number, { name: string; kind: number }>();
        for (const [id, v] of parent) named.set(id, { name: v.name, kind: v.kind });
        const start = await kg
          .prepare('SELECT name, kind FROM node WHERE id = ?')
          .bind(from)
          .first<{ name: string; kind: number }>();
        if (start) named.set(from, start);
        const relRows = await kg.prepare('SELECT id, name FROM rel').all<{ id: number; name: string }>();
        const relName = new Map(relRows.results.map((r) => [r.id, r.name]));
        return json({
          from,
          to,
          found: true,
          hops: chain.length - 1,
          searched: seen.size,
          path: chain.map((c, i) => ({
            id: c.id,
            name: named.get(c.id)?.name,
            kind: named.get(c.id)?.kind,
            // the relation that leads to the NEXT node, so the last one has none
            rel: i < chain.length - 1 ? relName.get(chain[i].rel ?? -1) ?? null : null,
          })),
        });
      }

      return fail('not found', 404);
    } catch (err) {
      return fail(err instanceof Error ? err.message : 'query failed', 500);
    }
  },
};
