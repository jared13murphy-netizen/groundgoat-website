// Runs a real page component in plain node, for the rule tests (12/28): the
// page's own source is compiled with the TypeScript we already have, with a
// very small stand-in for React's hooks, and its buttons and boxes are pressed
// by the test. No browser, no extra packages. Pictures and side components are
// left out; everything under src/lib and src/data is the real code.
import { readFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const SRC = fileURLToPath(new URL('..', import.meta.url))
const realNow = Date.now
const compiled = new Map<string, string>()

export class MemStore {
  m = new Map<string, string>()
  getItem(k: string) { return this.m.get(k) ?? null }
  setItem(k: string, v: string) { this.m.set(k, String(v)) }
  removeItem(k: string) { this.m.delete(k) }
}

export interface Browser { local: MemStore; tab: MemStore; now: number }
export const newBrowser = (): Browser => ({ local: new MemStore(), tab: new MemStore(), now: 0 })

type El = { t: any; p: any }
export type Answer = { status?: number; body?: unknown }
export type Server = (path: string, body: any) => Answer

/** Open (or reload) `file` at `url` in this browser. */
export async function openPage(file: string, url: string, b: Browser, server: Server, stubs: Record<string, any> = {}) {
  const calls: { path: string; body: any }[] = []
  const pushed: string[] = []
  const timers: any[] = []
  let live = true
  let left: string | null = null
  let u = new URL(url)
  const g = globalThis as any
  Date.now = () => realNow() + b.now

  class Hist { state = null; replaceState(_s: unknown, _t: string, href: string) { u = new URL(href, u) } }
  g.History = Hist
  const listen = { addEventListener() {}, removeEventListener() {} }
  const later = (f: any, ms: number) => { const t = setTimeout(() => { if (live) f() }, ms); timers.push(t); return t }
  const heard: Record<string, Set<any>> = {}
  g.window = {
    addEventListener: (k: string, f: any) => { (heard[k] ||= new Set()).add(f) },
    removeEventListener: (k: string, f: any) => { heard[k]?.delete(f) },
    localStorage: b.local, sessionStorage: b.tab, history: new Hist(), scrollTo() {}, scrollY: 0,
    setTimeout: later, clearTimeout, setInterval: () => 0, clearInterval() {},
    location: { get href() { return u.href }, set href(v: string) { left = v }, get search() { return u.search },
      get origin() { return u.origin }, get pathname() { return u.pathname } },
  }
  g.localStorage = b.local; g.sessionStorage = b.tab
  g.document = { ...listen, visibilityState: 'visible', referrer: '', cookie: '' }
  g.fetch = async (input: string, init: any = {}) => {
    const path = new URL(input, u).pathname.replace(/^\/api\/relay/, '/api')
    const body = init.body ? JSON.parse(init.body) : null
    calls.push({ path, body })
    const a = server(path, body)
    return new Response(JSON.stringify(a.body ?? {}), { status: a.status ?? 200 })
  }

  // ---- hooks ----
  const cells: any[] = []
  let at = 0, dirty = false, effects: (() => void)[] = []
  const same = (x?: any[], y?: any[]) => !!x && !!y && x.length === y.length && x.every((v, i) => Object.is(v, y[i]))
  const React: any = {
    useState(init: any) {
      const i = at++
      cells[i] ||= { v: typeof init === 'function' ? init() : init }
      const c = cells[i]
      c.set ||= (n: any) => { const v = typeof n === 'function' ? n(c.v) : n; if (!Object.is(v, c.v)) { c.v = v; dirty = true } }
      return [c.v, c.set]
    },
    useRef(v: any) { const i = at++; return (cells[i] ||= { current: v }) },
    useMemo(f: any, d: any[]) { const i = at++; if (!cells[i] || !same(cells[i].d, d)) cells[i] = { d, v: f() }; return cells[i].v },
    useCallback(f: any, d: any[]) { return React.useMemo(() => f, d) },
    useEffect(f: any, d?: any[]) {
      const i = at++; const c = (cells[i] ||= {})
      if (c.ran && same(c.d, d)) return
      c.ran = true; c.d = d
      effects.push(() => { c.off?.(); c.off = f() })
    },
    Suspense: 'suspense', Fragment: 'fragment',
  }
  React.useLayoutEffect = React.useEffect
  const jsx = (t: any, p: any) => ({ t, p })
  const nothing = () => null
  const params = () => new URLSearchParams(u.search)
  const router = { push: (h: string) => { pushed.push(h) }, replace: (h: string) => { pushed.push(h) } }
  const builtin: Record<string, any> = {
    react: { ...React, default: React }, 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'fragment' },
    'next/navigation': { useSearchParams: params, useRouter: () => router, usePathname: () => u.pathname },
    'next/link': { __esModule: true, default: 'a' }, 'next/image': { __esModule: true, default: 'img' },
    'lucide-react': new Proxy({}, { get: () => 'icon' }), ...stubs,
  }

  const mods = new Map<string, any>()
  const load = (path: string): any => {
    const f = [path, `${path}.ts`, `${path}.tsx`].find(x => /\.tsx?$/.test(x) && existsSync(x))
    if (!f) throw new Error(`no such module ${path}`)
    if (mods.has(f)) return mods.get(f).exports
    if (!compiled.has(f)) {
      compiled.set(f, ts.transpileModule(readFileSync(f, 'utf8'), { fileName: f, compilerOptions: {
        module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText)
    }
    const mod = { exports: {} as any }
    mods.set(f, mod)
    const need = (id: string) => {
      if (id in builtin) return builtin[id]
      if (id.startsWith('@/components/')) return new Proxy({ __esModule: true }, { get: (t: any, k) => t[k] ?? nothing })
      return load(id.startsWith('@/') ? SRC + id.slice(2) : fileURLToPath(new URL(id, `file://${f}`)))
    }
    new Function('require', 'module', 'exports', compiled.get(f)!)(need, mod, mod.exports)
    return mod.exports
  }

  let Page = load(SRC + file).default
  for (let el = Page(); el?.t === 'suspense'; ) { Page = el.p.children.t; break }

  let tree: any
  const settle = async () => {
    for (let quiet = 0, n = 0; quiet < 12; n++) {
      if (n > 400) throw new Error('the page never settles')
      if (dirty || !tree) {
        dirty = false; quiet = 0; at = 0; effects = []
        tree = Page()
        effects.forEach(run => run())
      } else quiet++
      await new Promise(r => setTimeout(r, 0))
    }
  }
  const all = (n: any, out: El[] = []): El[] => {
    if (Array.isArray(n)) n.forEach(x => all(x, out))
    else if (n && typeof n === 'object') { out.push(n); all(n.p?.children, out) }
    return out
  }
  const text = (n: any): string => Array.isArray(n) ? n.map(text).join('')
    : n && typeof n === 'object' ? text(n.p?.children) : n === null || n === undefined || typeof n === 'boolean' ? '' : String(n)
  const one = (what: string, ok: (e: El) => boolean) => {
    const e = all(tree).find(ok)
    if (!e) throw new Error(`not on the page: ${what}\n${text(tree).slice(0, 400)}`)
    return e
  }
  await settle()
  return {
    calls, pushed, text: () => text(tree), all: () => all(tree),
    get left() { return left }, get url() { return u.href },
    has: (label: string) => all(tree).some(e => (e.t === 'button' || e.t === 'a') && text(e).includes(label)),
    link: (label: string) => one(label, e => e.t === 'a' && text(e).trim() === label).p.href as string,
    async press(label: string) {
      one(label, e => e.t === 'button' && (text(e).includes(label) || e.p['aria-label'] === label)).p.onClick({ preventDefault() {} })
      await settle()
    },
    async type(id: string, value: string) {
      const e = one(id, x => (x.t === 'input' || x.t === 'select') && (x.p.id === id || x.p.name === id || x.p.placeholder === id))
      e.p.onChange({ target: { name: e.p.name, value, checked: true, type: e.p.type } })
      await settle()
    },
    async tick() {
      for (const i of [0, 1]) { all(tree).filter(e => e.t === 'input' && e.p.type === 'checkbox')[i].p.onChange({ target: { checked: true } }); await settle() }
    },
    async submit() { one('form', e => e.t === 'form').p.onSubmit({ preventDefault() {} }); await settle() },
    /** The browser tells the page something ('pageshow'). */
    async tell(k: string, e: any) { for (const f of [...(heard[k] || [])]) f(e); await settle() },
    /** The tab is gone (closed, or about to be loaded again). */
    close() { live = false; timers.forEach(clearTimeout) },
  }
}
